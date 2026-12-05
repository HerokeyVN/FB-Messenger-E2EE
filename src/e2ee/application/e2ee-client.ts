/**
 * E2EE Client - Layer orchestrator
 *
 * Ties together all E2EE layers:
 *   - DeviceStore (key persistence)
 *   - Signal Manager (DM + Group encryption)
 *   - Message Builder (protobuf)
 *   - Media Crypto (AES-CBC + HMAC + HKDF)
 *   - Media Upload (HTTP)
 *   - Noise Handshake (transport) - used by connection layer
 *
 * This replaces the stub E2EEService for actual E2EE message handling.
 */

import type { DeviceStore } from "../store/device-store.ts";
import type { MediaTypeKey } from "../media/media-crypto.ts";
import { encryptMedia, decryptMedia, expandMediaKey } from "../media/media-crypto.ts";
import { jpegScanLengths, computeScansSidecar, computeStreamingSidecar } from "../media/image-scans.ts";
import { isPng } from "../media/png-decode.ts";
import { transcodePngToJpeg } from "../media/png-to-jpeg.ts";
import {
  encryptDM,
  decryptDM,
  decryptDMPreKey,
  encryptGroup,
  decryptGroup,
  createSenderKeyDistributionMessage,
  processSKDM,
  establishSession,
  jidToAddress,
  hasSession,
} from "../signal/signal-manager.ts";
import type {
  E2EEDecryptMediaOptions,
  E2EEEncryptMediaResult,
  E2EESendTextOptions,
  EncryptionResult,
} from "../../models/e2ee.ts";
export type {
  E2EEDecryptMediaOptions,
  E2EEEncryptMediaOptions,
  E2EEEncryptMediaResult,
  E2EESendTextOptions,
  E2EESendTextResult,
  EncryptionResult,
  MediaFields,
} from "../../models/e2ee.ts";
import {
  encodeMessageApplication,
  encodeArmadilloMessageApplication,
  encodeRavenImageMessage,
  encodeRavenVideoMessage,
  encodeLocationXMA,
  encodeLocationPreviewTransport,
  encodeMessageTransport,
  MessageBuilder,
  encodeTextMessage,
  encodeImageMessage,
  encodeVideoMessage,
  encodeAudioMessage,
  encodeDocumentMessage,
  encodeStickerMessage,
  encodeReferenceStickerMessage,
  encodeReactionMessage,
  encodeEditMessage,
  encodeRevokeMessage,
} from "../message/message-builder.ts";
import type { ReplyToMeta } from "../message/builders/message-application.ts";
import { probeImageSize, trimPngTrailingData } from "../../utils/image-size.ts";
import type { RawPreKeyBundle } from "../../models/e2ee.ts";
import type { MediaUploadConfig, MmsTypeStr } from "../../models/media.ts";
import { uploadMedia } from "../media/media-upload.ts";
import { MmsType } from "../media/media-crypto.ts";

// Re-export ReplyToMeta for callers
export type { ReplyToMeta };

// Types

export interface DMTextFanoutPayloads {
  type: "dm";
  messageApp: Buffer;
  devicePayload: Buffer;
  selfDevicePayload: Buffer;
  frankingTag: Buffer;
}

// E2EEClient

export class E2EEClient {
  private store: DeviceStore;

  constructor(store: DeviceStore) {
    this.store = store;
  }

  // Session management

  /** Establish a session with a contact using their prekey bundle (X3DH). */
  async establishSession(recipientJid: string, bundle: RawPreKeyBundle): Promise<void> {
    const addr = jidToAddress(recipientJid);
    await establishSession(this.store, addr, bundle);
  }

  async processSenderKeyDistribution(
    senderJid: string,
    skdmBytes: Buffer,
    groupJid?: string,
  ): Promise<void> {
    await processSKDM(this.store, senderJid, skdmBytes, groupJid);
  }

  // Message encrypt (DM)

  /** Build DM text transports for V3 participant fanout. */
  async buildDMTextFanoutPayloads(opts: E2EESendTextOptions): Promise<DMTextFanoutPayloads> {
    const builder = new MessageBuilder().setText(opts.text);
    if (opts.replyToId && opts.replyToSenderJid) {
      const replyTo: ReplyToMeta = {
        messageId: opts.replyToId,
        // chatJid = remoteJID: the thread/chat that holds the quoted message
        // For DM, this is the peer's bare JID (toJid).
        chatJid: opts.toJid,
        // senderJid = participant: who sent the original message.
        // Caller must supply the correct sender JID via replyToSenderJid.
        senderJid: opts.replyToSenderJid,
      };
      builder.setReply(replyTo);
    }
    const consumerApp = builder.build();
    const { messageApp, frankingTag } = encodeMessageApplication(consumerApp, builder.getReply());

    return {
      type: "dm",
      messageApp,
      devicePayload: encodeMessageTransport({ messageApp }),
      selfDevicePayload: encodeMessageTransport({
        messageApp,
        dsm: { destinationJid: opts.toJid, phash: "" },
      }),
      frankingTag,
    };
  }

  /**
   * Build and encrypt a DM text message for Signal transport.
   * Kept for low-level callers; production send should fan out through participants.
   */
  async encryptDMText(opts: E2EESendTextOptions): Promise<Extract<EncryptionResult, { type: "dm" }>> {
    const fanout = await this.buildDMTextFanoutPayloads(opts);
    const recipientAddr = jidToAddress(opts.toJid);
    const selfAddr = jidToAddress(opts.selfJid);
    const encrypted = await encryptDM(this.store, recipientAddr, selfAddr, fanout.devicePayload);

    return {
      type: "dm",
      encrypted: { type: encrypted.type, ciphertext: Buffer.from(encrypted.ciphertext) },
      frankingTag: fanout.frankingTag,
      messageApp: fanout.messageApp,
    };
  }

  /** Build and encrypt a group text message. */
  async encryptGroupText(
    groupJid: string,
    selfJid: string,
    text: string,
    messageId: string,
    replyToId?: string,
    replyToSenderJid?: string
  ): Promise<Extract<EncryptionResult, { type: "group" }>> {
    const builder = new MessageBuilder().setText(text);
    if (replyToId && replyToSenderJid) {
      const replyTo: ReplyToMeta = {
        messageId: replyToId,
        // chatJid = remoteJID: for a group message, this is the group JID
        chatJid: groupJid,
        // participant: the specific member who sent the original message
        senderJid: replyToSenderJid,
      };
      builder.setReply(replyTo);
    }
    const consumerApp = builder.build();
    const { messageApp, frankingTag } = encodeMessageApplication(consumerApp, builder.getReply());

    const { skdm, distributionId } = await createSenderKeyDistributionMessage(this.store, groupJid, selfJid);

    const groupTransport = encodeMessageTransport({
      messageApp,
      backupDirective: { messageId, actionType: "UPSERT" },
    });
    // Per-device SKDM transport should not include application payload
    const deviceTransport = encodeMessageTransport({
      skdm: { groupId: groupJid, skdmBytes: Buffer.from(skdm.serialize()) },
    });
    // DSM is included only for sender's other devices (same user, different device)
    const selfDeviceTransport = encodeMessageTransport({
      skdm: { groupId: groupJid, skdmBytes: Buffer.from(skdm.serialize()) },
      dsm: { destinationJid: groupJid, phash: "" },
    });

    const groupCiphertext = await encryptGroup(this.store, groupJid, selfJid, groupTransport, distributionId);

    return {
      type: "group",
      messageApp,
      groupCiphertext: Buffer.from(groupCiphertext),
      devicePayload: Buffer.from(deviceTransport),
      selfDevicePayload: Buffer.from(selfDeviceTransport),
      skdmPayload: Buffer.from(groupTransport),
      skdm: {
        groupId: groupJid,
        skdmBytes: Buffer.from(skdm.serialize()),
        distributionId,
      },
      frankingTag,
    };
  }

  /** Build and encrypt a pre-built MessageApplication for a group send. */
  async encryptGroupMessageApplication(
    groupJid: string,
    selfJid: string,
    messageApp: Buffer,
    messageId: string,
  ): Promise<Omit<Extract<EncryptionResult, { type: "group" }>, "frankingTag">> {
    const { skdm, distributionId } = await createSenderKeyDistributionMessage(this.store, groupJid, selfJid);

    const groupTransport = encodeMessageTransport({
      messageApp,
      backupDirective: { messageId, actionType: "UPSERT" },
    });
    const deviceTransport = encodeMessageTransport({
      skdm: { groupId: groupJid, skdmBytes: Buffer.from(skdm.serialize()) },
    });
    const selfDeviceTransport = encodeMessageTransport({
      skdm: { groupId: groupJid, skdmBytes: Buffer.from(skdm.serialize()) },
      dsm: { destinationJid: groupJid, phash: "" },
    });

    const groupCiphertext = await encryptGroup(this.store, groupJid, selfJid, groupTransport, distributionId);

    return {
      type: "group",
      messageApp,
      groupCiphertext: Buffer.from(groupCiphertext),
      devicePayload: Buffer.from(deviceTransport),
      selfDevicePayload: Buffer.from(selfDeviceTransport),
      skdmPayload: Buffer.from(groupTransport),
      skdm: {
        groupId: groupJid,
        skdmBytes: Buffer.from(skdm.serialize()),
        distributionId,
      },
    };
  }

  /** Create a sender-key distribution payload for targeted group retry responses. */
  async createSenderKeyDistributionPayload(groupJid: string, selfJid: string): Promise<{ groupId: string; skdmBytes: Buffer; distributionId: string }> {
    const { skdm, distributionId } = await createSenderKeyDistributionMessage(this.store, groupJid, selfJid);
    return { groupId: groupJid, skdmBytes: Buffer.from(skdm.serialize()), distributionId };
  }

  /** Encrypt a MessageApplication payload directly to one device (used for retry responses). */
  async encryptMessageAppForDevice(
    recipientJid: string,
    selfJid: string,
    messageApp: Buffer,
    opts: {
      skdm?: { groupId: string; skdmBytes: Buffer };
      dsm?: { destinationJid: string; phash: string };
      backupDirective?: { messageId: string; actionType: "UPSERT" | "REMOVE" };
    } = {},
  ): Promise<{ type: "msg" | "pkmsg"; ciphertext: Buffer }> {
    const transport = encodeMessageTransport({
      messageApp,
      skdm: opts.skdm,
      dsm: opts.dsm,
      backupDirective: opts.backupDirective,
    });
    return this.encryptDevicePayload(recipientJid, selfJid, transport);
  }

  /** Check if a session exists for a given device JID. */
  async hasSession(jid: string): Promise<boolean> {
    const addr = jidToAddress(jid);
    return hasSession(this.store, addr);
  }

  /** Encrypt an SKDM for a specific device DM. */
  async encryptSKDM(recipientJid: string, selfJid: string, skdm: { groupId: string; skdmBytes: Buffer }): Promise<{ type: "msg" | "pkmsg"; ciphertext: Buffer }> {
    const transport = encodeMessageTransport({
      skdm, // No application payload for SKDM-only DM
    });

    const recipientAddr = jidToAddress(recipientJid);
    const selfAddr = jidToAddress(selfJid);
    const encrypted = await encryptDM(this.store, recipientAddr, selfAddr, transport);

    return {
      type: encrypted.type,
      ciphertext: Buffer.from(encrypted.ciphertext),
    };
  }

  async encryptDevicePayload(recipientJid: string, selfJid: string, payload: Buffer): Promise<{ type: "msg" | "pkmsg"; ciphertext: Buffer }> {
    const recipientAddr = jidToAddress(recipientJid);
    const selfAddr = jidToAddress(selfJid);
    const encrypted = await encryptDM(this.store, recipientAddr, selfAddr, payload);

    return {
      type: encrypted.type,
      ciphertext: Buffer.from(encrypted.ciphertext),
    };
  }

  // Message decrypt

  /** Decrypt a DM Signal message (type = "msg"). Returns raw MessageTransport bytes. */
  async decryptDMMessage(senderJid: string, ciphertext: Buffer): Promise<Buffer> {
    const addr = jidToAddress(senderJid);
    return decryptDM(this.store, addr, ciphertext);
  }

  /** Decrypt a DM PreKeySignalMessage (first message from sender). */
  async decryptDMPreKeyMessage(senderJid: string, selfJid: string, ciphertext: Buffer): Promise<Buffer> {
    const senderAddr = jidToAddress(senderJid);
    const selfAddr = jidToAddress(selfJid);
    return decryptDMPreKey(this.store, senderAddr, selfAddr, ciphertext);
  }

  async decryptGroupMessage(
    senderJid: string,
    ciphertext: Buffer,
    groupJid?: string,
  ): Promise<Buffer> {
    return decryptGroup(this.store, senderJid, ciphertext, groupJid);
  }

  // Media

  /** Encrypt media bytes for upload. Returns crypto fields + uploadable buffer. */
  encryptMedia(data: Buffer, type: MediaTypeKey) {
    return encryptMedia(data, type);
  }

  /** Decrypt downloaded E2EE media. */
  decryptMedia(opts: E2EEDecryptMediaOptions): Buffer {
    return decryptMedia(opts);
  }

  /**
   * Encrypt + upload media in one step.
   * Returns all fields needed to build a ConsumerApplication media message.
   * @param refreshConfig Optional callback to refresh upload config on 401.
   */
  async encryptAndUploadMedia(
    uploadConfig: MediaUploadConfig,
    data: Buffer,
    type: MediaTypeKey,
    mimeType: string,
    refreshConfig?: () => Promise<MediaUploadConfig>,
  ): Promise<E2EEEncryptMediaResult> {
    const mmsTypeStr = MmsType[type] as MmsTypeStr;
    // Normalize PNG uploads to end exactly at IEND (see trimPngTrailingData).
    const trimmedData = type === "image" ? trimPngTrailingData(data) : data;
    // Receiving clients only render JPEG image blobs, so PNG sources are
    // transcoded to JPEG before upload (the message keeps the original
    // metadata, including the original byte length, like native clients).
    let plainData = trimmedData;
    let reportedFileLength: number | undefined;
    if (type === "image" && isPng(trimmedData)) {
      const jpeg = transcodePngToJpeg(trimmedData);
      if (jpeg) {
        plainData = jpeg;
        reportedFileLength = trimmedData.length;
      }
    }
    const encrypted = encryptMedia(plainData, type);
    const uploaded = await uploadMedia(uploadConfig, encrypted.dataToUpload, encrypted.fileEncSHA256, mmsTypeStr, {
      refreshConfig,
    });

    const mediaKeyTimestamp = Math.floor(Date.now() / 1000);

    // Native clients always carry pixel dimensions (+ a downloadable
    // thumbnail built from them); without dimensions the receiving client
    // cannot render the photo and drops it. Probe headers for images.
    const probed = type === "image" ? probeImageSize(plainData) : undefined;

    // Native clients attach the JPEG scan segmentation + sidecar to every
    // image transport; the receiving client drops images without them.
    let scanFields: { scansSidecar: Buffer; scanLengths: number[] } | undefined;
    if (type === "image") {
      const scanLengths = jpegScanLengths(plainData);
      if (scanLengths) {
        const { iv, macKey } = expandMediaKey(encrypted.mediaKey, "image");
        scanFields = {
          scanLengths,
          scansSidecar: computeScansSidecar(encrypted.dataToUpload, iv, macKey, scanLengths),
        };
      }
    }

    // Native clients attach a streaming sidecar to every video transport;
    // receivers use it to progressively render the video while downloading.
    let streamingSidecar: Buffer | undefined;
    if (type === "video") {
      const { iv, macKey } = expandMediaKey(encrypted.mediaKey, "video");
      streamingSidecar = computeStreamingSidecar(encrypted.dataToUpload, iv, macKey);
    }

    return {
      mediaKey: encrypted.mediaKey,
      fileSHA256: encrypted.fileSHA256,
      fileEncSHA256: encrypted.fileEncSHA256,
      fileLength: encrypted.fileLength,
      directPath: uploaded.directPath,
      handle: uploaded.handle,
      objectId: uploaded.objectId,
      mediaFields: {
        mimeType,
        fileSHA256: encrypted.fileSHA256,
        fileLength: reportedFileLength ?? encrypted.fileLength,
        mediaKey: encrypted.mediaKey,
        fileEncSHA256: encrypted.fileEncSHA256,
        directPath: uploaded.directPath,
        objectId: uploaded.objectId,
        mediaKeyTimestamp,
        ...(probed ? { width: probed.width, height: probed.height } : {}),
        ...(scanFields ?? {}),
        ...(streamingSidecar ? { streamingSidecar } : {}),
      },
    };
  }

  // Message builder helpers (passthrough)

  buildTextMessage = encodeTextMessage;
  buildImageMessage = encodeImageMessage;
  buildVideoMessage = encodeVideoMessage;
  buildAudioMessage = encodeAudioMessage;
  buildDocumentMessage = encodeDocumentMessage;
  buildStickerMessage = encodeStickerMessage;
  buildReferenceStickerMessage = encodeReferenceStickerMessage;
  buildReactionMessage = encodeReactionMessage;
  buildEditMessage = encodeEditMessage;
  buildLocationXMA = encodeLocationXMA;
  buildLocationPreviewTransport = encodeLocationPreviewTransport;
  buildRevokeMessage = encodeRevokeMessage;
  buildMessageApplication = encodeMessageApplication;
  buildArmadilloMessageApplication = encodeArmadilloMessageApplication;
  buildRavenImageMessage = encodeRavenImageMessage;
  buildRavenVideoMessage = encodeRavenVideoMessage;
  buildMessageTransport = encodeMessageTransport;
}
