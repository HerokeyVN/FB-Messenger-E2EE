import type { MediaFields } from "../../../models/e2ee.ts";
import { ProtoWriter } from "../proto/proto-writer.ts";
import type { ReplyToMeta } from "./message-application.ts";

export type { MediaFields };
export type { ReplyToMeta };

// ConsumerApplication encoding


// MessageBuilder (Pattern 3: Builder Pattern with Type Safety)

type ContentType =
  | { type: "text"; text: string }
  | { type: "image"; media: MediaFields }
  | { type: "video"; media: MediaFields }
  | { type: "audio"; media: MediaFields }
  | { type: "document"; media: MediaFields }
  | { type: "sticker"; media: MediaFields }
  | { type: "reaction"; emoji: string; targetId: string }
  | { type: "edit"; text: string; targetId: string }
  | { type: "revoke"; targetId: string; fromMe: boolean };

export class MessageBuilder {
  private content?: ContentType;
  private replyTo?: ReplyToMeta;

  setReply(replyTo: ReplyToMeta): this {
    this.replyTo = replyTo;
    return this;
  }

  getReply(): ReplyToMeta | undefined {
    return this.replyTo;
  }

  setText(text: string): this {
    this.content = { type: "text", text };
    return this;
  }

  setImage(media: MediaFields): this {
    this.content = { type: "image", media };
    return this;
  }

  setVideo(media: MediaFields): this {
    this.content = { type: "video", media };
    return this;
  }

  setAudio(media: MediaFields): this {
    this.content = { type: "audio", media };
    return this;
  }

  setDocument(media: MediaFields): this {
    this.content = { type: "document", media };
    return this;
  }

  setSticker(media: MediaFields): this {
    this.content = { type: "sticker", media };
    return this;
  }

  setReaction(emoji: string, targetId: string): this {
    this.content = { type: "reaction", emoji, targetId };
    return this;
  }

  setEdit(text: string, targetId: string): this {
    this.content = { type: "edit", text, targetId };
    return this;
  }

  setRevoke(targetId: string, fromMe: boolean): this {
    this.content = { type: "revoke", targetId, fromMe };
    return this;
  }

  build(): Buffer {
    if (!this.content) throw new Error("Message content not set");

    switch (this.content.type) {
      case "text":
        return encodeTextMessage(this.content.text);
      case "image":
        return encodeImageMessage(this.content.media);
      case "video":
        return encodeVideoMessage(this.content.media);
      case "audio":
        return encodeAudioMessage(this.content.media);
      case "document":
        return encodeDocumentMessage(this.content.media);
      case "sticker":
        return encodeStickerMessage(this.content.media);
      case "reaction":
        return encodeReactionMessage(this.content.targetId, this.content.emoji);
      case "edit":
        return encodeEditMessage(this.content.targetId, this.content.text);
      case "revoke":
        return encodeRevokeMessage(this.content.targetId, this.content.fromMe);
      default:
        throw new Error("Unknown content type");
    }
  }
}

/**
 * Encode a ConsumerApplication text message.
 * Field 1 = Payload { field 1 = Content { field 1 = MessageText { field 1 = text } } }
 */
export function encodeTextMessage(text: string): Buffer {
  const msgText = encodeMessageText(text);
  const content = new ProtoWriter().bytes(1, msgText).build(); // oneof content field 1 = messageText
  const payload = new ProtoWriter().bytes(1, content).build(); // oneof payload field 1 = Content
  return new ProtoWriter().bytes(1, payload).build(); // ConsumerApplication { payload }
}

function encodeMessageText(text: string): Buffer {
  return new ProtoWriter().string(1, text).build();
}

const MEDIA_TRANSPORT_VERSION = 1;

function encodeMediaSubProtocol(payload: Buffer): Buffer {
  return new ProtoWriter()
    .bytes(1, payload)
    .varint(2, MEDIA_TRANSPORT_VERSION)
    .build();
}

function mediaKeyTimestampSeconds(m: MediaFields): bigint {
  const seconds = m.mediaKeyTimestamp ?? Math.floor(Date.now() / 1000);
  return BigInt(Math.max(0, Math.trunc(seconds)));
}

function optionalDimension(value: number | undefined): number | undefined {
  return value === undefined ? undefined : Math.max(0, Math.trunc(value));
}

/**
 * Encode WAMediaTransport.Ancillary.Thumbnail.
 *
 * Native clients attach a DownloadableThumbnail that mirrors the main file
 * (same hashes, media key, direct path and object ID - the "thumbnail" is
 * the same downloadable blob) plus the pixel dimensions. A thumbnail that
 * only carries width/height, or none at all, leaves the receiving client
 * without a renderable attachment, so it silently drops the photo.
 */
function encodeDownloadableThumbnailMetadata(m: MediaFields): Buffer | undefined {
  const width = optionalDimension(m.thumbnailWidth ?? m.width);
  const height = optionalDimension(m.thumbnailHeight ?? m.height);
  if (width === undefined && height === undefined) return undefined;

  // A separately uploaded thumbnail (video) carries its own media
  // descriptor; otherwise the thumbnail mirrors the main file (images).
  const hasOwnThumbnail = !!m.thumbnailDirectPath;
  let downloadable = new ProtoWriter()
    .bytes(1, hasOwnThumbnail ? m.thumbnailFileSHA256! : m.fileSHA256)
    .bytes(2, hasOwnThumbnail ? m.thumbnailFileEncSHA256! : m.fileEncSHA256)
    .string(3, hasOwnThumbnail ? m.thumbnailDirectPath! : m.directPath)
    .bytes(4, hasOwnThumbnail ? m.thumbnailMediaKey! : m.mediaKey)
    .uint64_varint(5, hasOwnThumbnail && m.thumbnailMediaKeyTimestamp !== undefined ? BigInt(Math.max(0, Math.trunc(m.thumbnailMediaKeyTimestamp))) : mediaKeyTimestampSeconds(m));
  const objectId = hasOwnThumbnail ? m.thumbnailObjectId : m.objectId;
  if (objectId) downloadable = downloadable.string(6, objectId);

  let thumbnail = new ProtoWriter().bytes(2, downloadable.build());
  if (width !== undefined) thumbnail = thumbnail.varint(3, width);
  if (height !== undefined) thumbnail = thumbnail.varint(4, height);
  return thumbnail.build();
}

/**
 * Encode WAMediaTransport.WAMediaTransport.
 *
 * Modern Messenger media messages no longer carry a flat media payload directly in
 * ImageMessage/VideoMessage/etc. They carry a WACommon.SubProtocol whose payload
 * is a concrete media transport (ImageTransport, VideoTransport, ...). Each media
 * transport then nests this common WAMediaTransport with the encrypted-file
 * checksums, key, direct path, mimetype, file length and upload object ID.
 */
function encodeCommonMediaTransport(m: MediaFields, includeThumbnailMetadata: boolean): Buffer {
  const integral = new ProtoWriter()
    .bytes(1, m.fileSHA256)
    .bytes(2, m.mediaKey)
    .bytes(3, m.fileEncSHA256)
    .string(4, m.directPath)
    .uint64_varint(5, mediaKeyTimestampSeconds(m))
    .build();

  let ancillary = new ProtoWriter()
    .uint64_varint(1, BigInt(Math.max(0, Math.trunc(m.fileLength))))
    .string(2, m.mimeType);

  const thumbnail = includeThumbnailMetadata ? encodeDownloadableThumbnailMetadata(m) : undefined;
  if (thumbnail) ancillary = ancillary.bytes(3, thumbnail);
  if (m.objectId) ancillary = ancillary.string(4, m.objectId);

  return new ProtoWriter()
    .bytes(1, integral)
    .bytes(2, ancillary.build())
    .build();
}

function encodeMediaTransportIntegral(commonTransport: Buffer): Buffer {
  return new ProtoWriter().bytes(1, commonTransport).build();
}

function encodeImageTransportPayload(m: MediaFields): Buffer {
  const width = optionalDimension(m.width);
  const height = optionalDimension(m.height);
  const transport = encodeCommonMediaTransport(m, true);

  let ancillary = new ProtoWriter();
  if (height !== undefined) ancillary = ancillary.varint(1, height);
  if (width !== undefined) ancillary = ancillary.varint(2, width);
  if (m.scansSidecar && m.scansSidecar.length > 0) ancillary = ancillary.bytes(3, m.scansSidecar);
  // Native Messenger writes scanLengths as unpacked repeated varints.
  if (m.scanLengths) {
    for (const len of m.scanLengths) ancillary = ancillary.varint(4, len);
  }
  // Native Messenger sends hdType explicitly as NONE (0) for normal images.
  ancillary = ancillary.varint(6, 0);

  return new ProtoWriter()
    .bytes(1, encodeMediaTransportIntegral(transport))
    .bytes(2, ancillary.build())
    .build();
}

/**
 * Encode the ImageTransport carried as an XMA location card preview.
 * Mirrors the native preview shape: the transport ancillary carries
 * only the mimetype and upload object ID (no file length, no
 * thumbnail), and the image ancillary carries dimensions plus the
 * scans sidecar; scan lengths are written only for multi-scan images
 * (native single-scan previews omit them).
 */
export function encodeLocationPreviewTransport(m: MediaFields): Buffer {
  const integral = new ProtoWriter()
    .bytes(1, m.fileSHA256)
    .bytes(2, m.mediaKey)
    .bytes(3, m.fileEncSHA256)
    .string(4, m.directPath)
    .uint64_varint(5, mediaKeyTimestampSeconds(m))
    .build();

  let transportAncillary = new ProtoWriter().string(2, m.mimeType);
  if (m.objectId) transportAncillary = transportAncillary.string(4, m.objectId);
  const transport = new ProtoWriter()
    .bytes(1, integral)
    .bytes(2, transportAncillary.build())
    .build();

  const width = optionalDimension(m.width);
  const height = optionalDimension(m.height);
  let ancillary = new ProtoWriter();
  if (height !== undefined) ancillary = ancillary.varint(1, height);
  if (width !== undefined) ancillary = ancillary.varint(2, width);
  if (m.scansSidecar && m.scansSidecar.length > 0) ancillary = ancillary.bytes(3, m.scansSidecar);
  if (m.scanLengths && m.scanLengths.length > 1) {
    for (const len of m.scanLengths) ancillary = ancillary.varint(4, len);
  }

  return new ProtoWriter()
    .bytes(1, encodeMediaTransportIntegral(transport))
    .bytes(2, ancillary.build())
    .build();
}

function encodeVideoTransportPayload(m: MediaFields): Buffer {
  const width = optionalDimension(m.width);
  const height = optionalDimension(m.height);
  const seconds = optionalDimension(m.seconds);
  const transport = encodeCommonMediaTransport(m, true);

  let ancillary = new ProtoWriter();
  if (seconds !== undefined) ancillary = ancillary.varint(1, seconds);
  // Native Messenger sends gifPlayback explicitly as false for normal videos.
  ancillary = ancillary.bool(3, false);
  if (height !== undefined) ancillary = ancillary.varint(4, height);
  if (width !== undefined) ancillary = ancillary.varint(5, width);
  if (m.streamingSidecar && m.streamingSidecar.length > 0) ancillary = ancillary.bytes(6, m.streamingSidecar);
  // Native Messenger sends isHd explicitly as false for normal videos.
  ancillary = ancillary.bool(9, false);

  return new ProtoWriter()
    .bytes(1, encodeMediaTransportIntegral(transport))
    .bytes(2, ancillary.build())
    .build();
}

function encodeAudioTransportPayload(m: MediaFields): Buffer {
  const seconds = optionalDimension(m.seconds);
  const transport = encodeCommonMediaTransport(m, false);

  let ancillary = new ProtoWriter();
  if (seconds !== undefined) ancillary = ancillary.varint(1, seconds);

  return new ProtoWriter()
    .bytes(1, encodeMediaTransportIntegral(transport))
    .bytes(2, ancillary.build())
    .build();
}

function encodeDocumentTransportPayload(m: MediaFields): Buffer {
  const transport = encodeCommonMediaTransport(m, false);
  return new ProtoWriter()
    .bytes(1, encodeMediaTransportIntegral(transport))
    .bytes(2, Buffer.alloc(0))
    .build();
}

function encodeStickerTransportPayload(m: MediaFields): Buffer {
  const width = optionalDimension(m.width);
  const height = optionalDimension(m.height);
  const transport = encodeCommonMediaTransport(m, true);

  const integral = new ProtoWriter()
    .bytes(1, transport)
    .build();

  let ancillary = new ProtoWriter();
  if (height !== undefined) ancillary = ancillary.varint(2, height);
  if (width !== undefined) ancillary = ancillary.varint(3, width);

  return new ProtoWriter()
    .bytes(1, integral)
    .bytes(2, ancillary.build())
    .build();
}

/**
 * Encode the WACommon.SubProtocol carrying a single image media transport.
 * This is the value of ImageMessage.image (ConsumerApplication).
 */
export function encodeImageSubProtocol(m: MediaFields): Buffer {
  return encodeMediaSubProtocol(encodeImageTransportPayload(m));
}

/** Encode the WACommon.SubProtocol carrying a single video media transport. */
export function encodeVideoSubProtocol(m: MediaFields): Buffer {
  return encodeMediaSubProtocol(encodeVideoTransportPayload(m));
}

/** Encode a ConsumerApplication image message. */
export function encodeImageMessage(m: MediaFields): Buffer {
  let w = new ProtoWriter().bytes(1, encodeImageSubProtocol(m));
  // Native Messenger always includes the caption field on image messages,
  // as zero-length bytes when there is no caption. The official app drops
  // image messages whose caption field is absent entirely.
  w = w.bytes(2, m.caption ? encodeMessageText(m.caption) : Buffer.alloc(0));
  const content = new ProtoWriter().bytes(2, w.build()).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a ConsumerApplication video message. */
export function encodeVideoMessage(m: MediaFields): Buffer {
  let w = new ProtoWriter().bytes(1, encodeMediaSubProtocol(encodeVideoTransportPayload(m)));
  if (m.caption) w = w.bytes(2, encodeMessageText(m.caption));
  const content = new ProtoWriter().bytes(9, w.build()).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a ConsumerApplication audio/voice message. */
export function encodeAudioMessage(m: MediaFields): Buffer {
  let w = new ProtoWriter().bytes(1, encodeMediaSubProtocol(encodeAudioTransportPayload(m)));
  if (m.ptt) w = w.bool(2, true);
  const content = new ProtoWriter().bytes(8, w.build()).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a ConsumerApplication document message. */
export function encodeDocumentMessage(m: MediaFields): Buffer {
  let w = new ProtoWriter().bytes(1, encodeMediaSubProtocol(encodeDocumentTransportPayload(m)));
  if (m.fileName) w = w.string(2, m.fileName);
  const content = new ProtoWriter().bytes(7, w.build()).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a ConsumerApplication sticker message. */
export function encodeStickerMessage(m: MediaFields): Buffer {
  const stickerMsg = new ProtoWriter()
    .bytes(1, encodeMediaSubProtocol(encodeStickerTransportPayload(m)))
    .build();
  const content = new ProtoWriter().bytes(12, stickerMsg).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

export interface ReferenceStickerOptions {
  /** Platform sticker ID (doubles as the receiver fetch ID). */
  stickerId: string;
  /** Sticker width in pixels, when known. */
  width?: number;
  /** Sticker height in pixels, when known. */
  height?: number;
  /** Animated sticker (StickerTransport.Integral.isAnimated). */
  isAnimated?: boolean;
}

/**
 * Encode a ConsumerApplication sticker message that references a
 * platform sticker instead of uploaded media - the shape native
 * clients send for pack stickers. The StickerTransport carries an
 * empty media integral; the sticker is identified purely by its
 * receiver fetch ID, with a webp thumbnail descriptor and dimensions
 * in the ancillary. Pair it with the sticker metadata JSON in the
 * MessageApplication metadata (see sendStickerAction).
 */
export function encodeReferenceStickerMessage(opts: ReferenceStickerOptions): Buffer {
  const width = optionalDimension(opts.width);
  const height = optionalDimension(opts.height);

  let transportAncillary = new ProtoWriter().string(2, "image/webp");
  if (width !== undefined && height !== undefined) {
    const thumbnail = new ProtoWriter().varint(3, width).varint(4, height).build();
    transportAncillary = transportAncillary.bytes(3, thumbnail);
  }
  const transport = new ProtoWriter()
    .bytes(1, Buffer.alloc(0))
    .bytes(2, transportAncillary.build())
    .build();

  let integral = new ProtoWriter().bytes(1, transport);
  if (opts.isAnimated) integral = integral.bool(2, true);
  integral = integral.string(3, opts.stickerId);

  let ancillary = new ProtoWriter();
  if (height !== undefined) ancillary = ancillary.varint(2, height);
  if (width !== undefined) ancillary = ancillary.varint(3, width);
  ancillary = ancillary.bool(7, false).string(8, opts.stickerId);

  const stickerTransport = new ProtoWriter()
    .bytes(1, integral.build())
    .bytes(2, ancillary.build())
    .build();

  const stickerMsg = new ProtoWriter()
    .bytes(1, encodeMediaSubProtocol(stickerTransport))
    .build();
  const content = new ProtoWriter().bytes(12, stickerMsg).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

export interface MessageKeyOptions {
  remoteJid?: string;
  fromMe?: boolean;
  participant?: string;
}

export interface ReactionMessageKeyOptions extends MessageKeyOptions {
  senderTimestampMs?: number;
}

function encodeMessageKey(messageId: string, keyOpts: MessageKeyOptions = {}): Buffer {
  let key = new ProtoWriter();
  if (keyOpts.remoteJid) key = key.string(1, keyOpts.remoteJid);
  if (typeof keyOpts.fromMe === "boolean") key = key.bool(2, keyOpts.fromMe);
  key = key.string(3, messageId);
  if (keyOpts.participant) key = key.string(4, keyOpts.participant);
  return key.build();
}

/** Encode a reaction message. */
export function encodeReactionMessage(targetMessageId: string, emoji: string, keyOpts: ReactionMessageKeyOptions = {}): Buffer {
  const reaction = new ProtoWriter()
    .bytes(1, encodeMessageKey(targetMessageId, keyOpts))
    .string(2, emoji)
    .uint64_varint(4, BigInt(keyOpts.senderTimestampMs ?? Date.now()))
    .build();
  const content = new ProtoWriter().bytes(16, reaction).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a message edit. */
export function encodeEditMessage(targetMessageId: string, newText: string): Buffer {
  const key = new ProtoWriter().string(3, targetMessageId).build();
  const msgText = new ProtoWriter().string(1, newText).build();
  const edit = new ProtoWriter()
    .bytes(1, key)
    .bytes(2, msgText)
    .uint64_varint(3, BigInt(Date.now()))
    .build();
  const content = new ProtoWriter().bytes(19, edit).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/** Encode a revoke (unsend) message. */
export function encodeRevokeMessage(messageId: string, keyOptsOrFromMe: MessageKeyOptions | boolean = true): Buffer {
  const keyOpts = typeof keyOptsOrFromMe === "boolean"
    ? { fromMe: keyOptsOrFromMe }
    : keyOptsOrFromMe;
  const revoke = new ProtoWriter().bytes(1, encodeMessageKey(messageId, keyOpts)).build();
  const applicationData = new ProtoWriter().bytes(1, revoke).build();
  const payload = new ProtoWriter().bytes(2, applicationData).build();
  return new ProtoWriter().bytes(1, payload).build();
}
