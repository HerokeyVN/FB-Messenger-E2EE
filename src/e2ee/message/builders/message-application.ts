import { createHmac, randomBytes } from "node:crypto";
import { FB_ARMADILLO_MESSAGE_VERSION, FB_CONSUMER_MESSAGE_VERSION } from "../constants.ts";
import { ProtoWriter } from "../proto/proto-writer.ts";

// MessageApplication encoding

/**
 * Reply-to (quoted message) metadata for MessageApplication.Metadata.QuotedMessage.
 *
 * Proto schema (WAMsgApplication.proto):
 *   message QuotedMessage {
 *     optional string stanzaID   = 1;  // message ID of the quoted message
 *     optional string remoteJID  = 2;  // chat JID (thread) that contains the quoted message
 *     optional string participant = 3; // sender JID of the quoted message (required for groups)
 *   }
 */
export interface ReplyToMeta {
  /** Message ID (stanzaID) of the quoted message. */
  messageId: string;
  /** Chat JID (remoteJID) — the thread where the quoted message lives. */
  chatJid: string;
  /**
   * Sender JID (participant) of the quoted message.
   * - For DM: same as chatJid (the peer's bare JID).
   * - For group: the specific member JID who sent the original message.
   */
  senderJid: string;
}

/**
 * Wrap an application payload into a MessageApplication.
 * Returns (messageApp bytes, frankingKey, frankingTag).
 *
 * subProtocolField selects the SubProtocolPayload oneof slot:
 *   2 = consumerMessage (ConsumerApplication)
 *   7 = armadillo (ArmadilloApplication)
 */
function encodeApplication(
  subProtocolField: 2 | 7,
  applicationBytes: Buffer,
  subProtocolVersion: number,
  replyTo?: ReplyToMeta,
  group?: GroupMeta,
  readonlyMetadata?: string
): {
  messageApp: Buffer;
  frankingKey: Buffer;
  frankingTag: Buffer;
} {
  // Native clients stamp a 19-byte franking key and an explicit
  // isForwarded=false (metadata field 6); a 32-byte key or a missing
  // isForwarded makes the official app drop quoted messages entirely
  // (plain messages are tolerated). Verified live 2026-12-01.
  const frankingKey = randomBytes(19);

  // SubProtocol { payload=applicationBytes, version=subProtocolVersion }
  const subProtocol = new ProtoWriter()
    .bytes(1, applicationBytes)
    .varint(2, subProtocolVersion)
    .build();

  // MessageApplication.SubProtocolPayload {
  //   futureProof = PLACEHOLDER (field 1)
  //   consumerMessage / armadillo = WACommon.SubProtocol (field 2 / 7)
  // }
  const payloadSubProto = new ProtoWriter()
    .varint(1, 0)
    .bytes(subProtocolField, subProtocol)
    .build();

  // MessageApplication.Payload { subProtocol = payloadSubProto } (field 4)
  const appPayload = new ProtoWriter().bytes(4, payloadSubProto).build();

  // MessageApplication_Metadata { frankingKey=8, frankingVersion=9, quotedMessage=10 }
  let metadataWriter = new ProtoWriter()
    .varint(6, 0) // isForwarded=false, written explicitly like native clients
    .bytes(8, frankingKey)
    .varint(9, 0); // frankingVersion

  if (replyTo) {
    // QuotedMessage {
    //   stanzaID   = field 1 (message ID of the quoted message)
    //   remoteJID  = field 2 (JID of the chat/thread, NOT the sender)
    //   participant = field 3 (JID of the original sender; same as remoteJID for DM)
    // }
    // Native DM quotes carry only stanzaID + participant (no remoteJID);
    // a remoteJID on a DM quote makes the official app drop the whole
    // message (verified live 2026-12-01: quoted sends never arrived,
    // plain sends did). Groups keep remoteJID (the group JID).
    const bareJid = (jid: string) => jid.replace(/^(\d+)\.\d+(@msgr)$/, "$1$2");
    const quotedWriter = new ProtoWriter().string(1, replyTo.messageId);
    if (replyTo.chatJid.includes("@g.us")) {
      quotedWriter.string(2, replyTo.chatJid);
    }
    const quoted = quotedWriter.string(3, bareJid(replyTo.senderJid)).build();
    metadataWriter = metadataWriter.bytes(10, quoted);
  }

  if (readonlyMetadata) {
    // Metadata.readonlyMetadataDataclass (field 12): a JSON dataclass
    // string some message kinds must carry (platform stickers stamp
    // their pack/sticker IDs here).
    metadataWriter = metadataWriter.string(12, readonlyMetadata);
  }

  if (group) {
    // Batch grouping metadata: a native multi-photo pick sends each photo
    // as its own message but stamps all of them with one groupID plus
    // groupSize/groupIndex; the receiving client renders them as one
    // grouped album. Verified by raw capture 2026-12-01.
    metadataWriter = metadataWriter
      .string(13, group.groupId)
      .varint(14, group.groupSize)
      .varint(15, group.groupIndex);
  }

  const metadata = metadataWriter.build();

  // MessageApplication { payload, metadata }
  const messageApp = new ProtoWriter()
    .bytes(1, appPayload)
    .bytes(2, metadata)
    .build();

  // frankingTag = HMAC-SHA256(frankingKey, messageApp)
  const frankingTag = createHmac("sha256", frankingKey).update(messageApp).digest();

  return { messageApp, frankingKey, frankingTag };
}

export interface GroupMeta {
  /** Shared batch ID (Metadata.groupID, field 13). Native uses an uppercase UUID. */
  groupId: string;
  /** Total number of messages in the batch (Metadata.groupSize, field 14). */
  groupSize: number;
  /** Zero-based position of this message in the batch (Metadata.groupIndex, field 15). */
  groupIndex: number;
}

/** Wrap a ConsumerApplication payload into a MessageApplication. */
export function encodeMessageApplication(
  consumerAppBytes: Buffer,
  replyTo?: ReplyToMeta,
  group?: GroupMeta,
  readonlyMetadata?: string
): {
  messageApp: Buffer;
  frankingKey: Buffer;
  frankingTag: Buffer;
} {
  return encodeApplication(2, consumerAppBytes, FB_CONSUMER_MESSAGE_VERSION, replyTo, group, readonlyMetadata);
}

export function encodeArmadilloMessageApplication(
  armadilloAppBytes: Buffer,
  replyTo?: ReplyToMeta,
  group?: GroupMeta
): {
  messageApp: Buffer;
  frankingKey: Buffer;
  frankingTag: Buffer;
} {
  return encodeApplication(7, armadilloAppBytes, FB_ARMADILLO_MESSAGE_VERSION, replyTo, group);
}

