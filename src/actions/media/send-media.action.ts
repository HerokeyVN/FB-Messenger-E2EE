import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import type { ActionContext } from "../../core/action-context.ts";
import type { SendMediaInput, SendMultipleMediaInput, SendStickerInput, DownloadMediaInput, SendAttachmentItem } from "../../models/messaging.ts";
import { now } from "../../utils/fca-utils.ts";
import { normalizeDMThreadToJid, toBareMessengerJid, sameMessengerDevice, sameMessengerUser, uniqueJids } from "../../e2ee/application/fanout-planner.ts";
import { encodeNode, marshal as marshalBinary } from "../../e2ee/transport/binary/wa-binary.ts";
import { logger } from "../../utils/logger.ts";
import type { MediaFields } from "../../models/e2ee.ts";

export type MediaTypeKey = "image" | "video" | "audio" | "document";

function inferMediaType(fileName: string, mimeType?: string): MediaTypeKey {
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";

  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp"].includes(ext)) return "image";
  if (["mp4", "mov", "avi", "mkv", "webm", "3gp", "m4v"].includes(ext)) return "video";
  if (["mp3", "ogg", "aac", "flac", "wav", "m4a", "opus"].includes(ext)) return "audio";
  return "document";
}

/**
 * Common E2EE media send for DM (fanout per-device encrypted message).
 * All E2EE media messages use type="text" because the server cannot see the actual content.
 */
async function sendE2EEMediaDM(
  ctx: ActionContext,
  input: SendMediaInput,
  mediaType: MediaTypeKey,
  buildMessage: (fields: Record<string, unknown>) => Buffer,
  buildViewOnceMessage?: (fields: Record<string, unknown>) => Buffer,
): Promise<Record<string, unknown>> {
  const e2eeSocket = ctx.requireE2EESocket();
  if (input.threadId.includes("@g.us") || input.threadId.includes(".g.")) {
    throw new Error(`E2EE group ${mediaType} send is not implemented yet`);
  }

  const e2eeClient = ctx.e2eeService.getClient();
  const selfJid = ctx.getSelfE2EEJid();
  const toJid = normalizeDMThreadToJid(input.threadId);
  const messageId = String(BigInt(Math.floor(Math.random() * 1e15)));

  const uploadConfig = await ctx.getMediaUploadConfig();
  const defaultMime = mediaType === "image" ? "image/png" : mediaType === "video" ? "video/mp4" : mediaType === "audio" ? "audio/ogg" : "application/octet-stream";
  
  const refreshUploadConfig = async () => {
    logger.info("sendMediaAction", `Media upload 401, refreshing media_conn config...`);
    return ctx.refreshMediaUploadConfig();
  };
  const media = await e2eeClient.encryptAndUploadMedia(
    uploadConfig,
    input.data,
    mediaType,
    input.mimeType || defaultMime,
    refreshUploadConfig,
  );

  // Caller-provided dimensions win over the upload-time probe.
  const mediaFields = { ...media.mediaFields } as Record<string, unknown>;
  if (input.width !== undefined) mediaFields.width = input.width;
  if (input.height !== undefined) mediaFields.height = input.height;
  // A caller-provided video thumbnail is uploaded as its own image media;
  // the video's DownloadableThumbnail then points at the thumbnail upload
  // instead of the video file itself, like native clients.
  if (mediaType === "video" && input.thumbnail) {
    const thumb = await e2eeClient.encryptAndUploadMedia(
      uploadConfig,
      input.thumbnail,
      "image",
      "image/jpeg",
      refreshUploadConfig,
    );
    mediaFields.thumbnailFileSHA256 = thumb.fileSHA256;
    mediaFields.thumbnailFileEncSHA256 = thumb.fileEncSHA256;
    mediaFields.thumbnailDirectPath = thumb.directPath;
    mediaFields.thumbnailMediaKey = thumb.mediaKey;
    mediaFields.thumbnailObjectId = thumb.objectId;
    mediaFields.thumbnailMediaKeyTimestamp = thumb.mediaFields.mediaKeyTimestamp;
    if (thumb.mediaFields.width !== undefined) mediaFields.thumbnailWidth = thumb.mediaFields.width;
    if (thumb.mediaFields.height !== undefined) mediaFields.thumbnailHeight = thumb.mediaFields.height;
  }
  const replyTo = input.replyToMessageId
    ? {
        messageId: input.replyToMessageId,
        chatJid: toJid,
        senderJid: input.replyToSenderJid ?? toJid,
      }
    : undefined;
  const group = input.groupId !== undefined && input.groupSize !== undefined && input.groupIndex !== undefined
    ? { groupId: input.groupId, groupSize: input.groupSize, groupIndex: input.groupIndex }
    : undefined;
  // View-once media travels as an Armadillo Raven message instead of a
  // consumer media message; upload, fanout and transport are identical.
  const useViewOnce = Boolean(input.viewOnce && buildViewOnceMessage);
  const appBytes = useViewOnce ? buildViewOnceMessage!(mediaFields) : buildMessage(mediaFields);
  const { messageApp, frankingTag } = useViewOnce
    ? e2eeClient.buildArmadilloMessageApplication(appBytes, replyTo, group)
    : e2eeClient.buildMessageApplication(appBytes, replyTo, group);

  // Native Messenger media DMs carry a backup directive (UPSERT) in the
  // transport ancillary; the official app's mailbox ingest relies on it and
  // silently drops media messages that arrive without one.
  const devicePayload = e2eeClient.buildMessageTransport({
    messageApp,
    backupDirective: { messageId, actionType: "UPSERT" },
  });
  const selfDevicePayload = e2eeClient.buildMessageTransport({
    messageApp,
    dsm: { destinationJid: toJid, phash: "" },
    backupDirective: { messageId, actionType: "UPSERT" },
  });

  const participantNodes: Buffer[] = [];
  const deviceJids = uniqueJids(await ctx.e2eeHandler.getDeviceList([toJid, toBareMessengerJid(selfJid)]));
  if (deviceJids.length === 0) {
    logger.warn("sendMediaAction", `No E2EE devices discovered for ${toJid}; sending empty participant list`);
  }

  for (const deviceJid of deviceJids) {
    if (sameMessengerDevice(deviceJid, selfJid)) continue;

    try {
      if (!(await e2eeClient.hasSession(deviceJid))) {
        logger.info("sendMediaAction", `Establishing new session with ${deviceJid}`);
        const bundle = await ctx.e2eeHandler.getPreKeyBundle(deviceJid);
        await e2eeClient.establishSession(deviceJid, bundle);
      }

      const payload = sameMessengerUser(deviceJid, selfJid)
        ? selfDevicePayload
        : devicePayload;
      const encrypted = await e2eeClient.encryptDevicePayload(deviceJid, selfJid, payload);

      participantNodes.push(encodeNode("to", { jid: deviceJid }, [
        encodeNode("enc", { v: "3", type: encrypted.type, mediatype: mediaType }, encrypted.ciphertext),
      ]));
    } catch (err) {
      logger.error("sendMediaAction", `Failed to encrypt E2EE ${mediaType} fanout to ${deviceJid}:`, err);
    }
  }

  const msgNode = encodeNode("message", { to: toJid, type: "media", id: messageId }, [
    encodeNode("participants", {}, participantNodes),
    encodeNode("franking", {}, [
      encodeNode("franking_tag", {}, frankingTag),
    ]),
    encodeNode("trace", {}, [
      encodeNode("request_id", {}, Buffer.from(randomUUID().replace(/-/g, ""), "hex")),
    ]),
  ]);

  await e2eeSocket.sendFrame(marshalBinary(msgNode));
  ctx.outgoingE2EECache.remember({
    kind: "dm",
    chatJid: toJid,
    messageId,
    messageType: mediaType,
    messageApp,
    frankingTag,
    createdAtMs: now(),
  });
  logger.info("sendMediaAction", `E2EE ${mediaType} sent to ${toJid} with ${participantNodes.length} devices`);
  return { messageId, timestampMs: now(), directPath: media.directPath };
}

export async function sendImageAction(ctx: ActionContext, input: SendMediaInput): Promise<Record<string, unknown>> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    return sendE2EEMediaDM(ctx, input, "image", (fields) => ctx.e2eeService.getClient().buildImageMessage({ ...fields as unknown as MediaFields, caption: input.caption }), (fields) => ctx.e2eeService.getClient().buildRavenImageMessage(fields as unknown as MediaFields));
  }
  return ctx.mediaService.sendImage(ctx.requireApi(), input);
}

export async function sendVideoAction(ctx: ActionContext, input: SendMediaInput): Promise<Record<string, unknown>> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    return sendE2EEMediaDM(ctx, input, "video", (fields) => ctx.e2eeService.getClient().buildVideoMessage({ ...fields as unknown as MediaFields, caption: input.caption }), (fields) => ctx.e2eeService.getClient().buildRavenVideoMessage(fields as unknown as MediaFields));
  }
  return ctx.mediaService.sendVideo(ctx.requireApi(), input);
}

export async function sendAudioAction(ctx: ActionContext, input: SendMediaInput): Promise<Record<string, unknown>> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    return sendE2EEMediaDM(ctx, input, "audio", (fields) => ctx.e2eeService.getClient().buildAudioMessage(fields as unknown as MediaFields));
  }
  return ctx.mediaService.sendAudio(ctx.requireApi(), input);
}

export async function sendFileAction(ctx: ActionContext, input: SendMediaInput): Promise<Record<string, unknown>> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    return sendE2EEMediaDM(ctx, input, "document", (fields) => ctx.e2eeService.getClient().buildDocumentMessage({ ...fields as unknown as MediaFields, fileName: input.fileName, caption: input.caption }));
  }
  return ctx.mediaService.sendFile(ctx.requireApi(), input);
}

export async function sendFilesAction(
  ctx: ActionContext,
  input: SendMultipleMediaInput,
): Promise<Record<string, unknown> | Record<string, unknown>[]> {
  if (input.attachments.length === 0) {
    throw new Error("sendFiles requires at least one attachment");
  }

  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    // Native Messenger sends a multi-photo pick as consecutive
    // single-image messages (verified by raw capture 2026-12-01); the
    // receiving client groups them visually. The Armadillo gallery shape
    // is a WhatsApp construct the official app does not render in DMs,
    // so multi-attachment sends use the per-attachment path below.

    // E2EE: send each attachment as its own encrypted message, stamped
    // with shared grouping metadata so the receiver renders one album.
    const batchGroupId = input.attachments.length > 1 ? randomUUID().toUpperCase() : undefined;
    const results: Record<string, unknown>[] = [];
    for (let i = 0; i < input.attachments.length; i++) {
      const att: SendAttachmentItem = input.attachments[i]!;
      const mediaInput: SendMediaInput = {
        threadId: input.threadId,
        data: att.data,
        fileName: att.fileName,
        mimeType: att.mimeType,
        // Caption on first attachment only
        caption: i === 0 ? input.caption : undefined,
        replyToMessageId: i === 0 ? input.replyToMessageId : undefined,
        width: att.width,
        height: att.height,
        seconds: att.seconds,
        ptt: att.ptt,
        viewOnce: att.viewOnce,
        groupId: batchGroupId,
        groupSize: batchGroupId ? input.attachments.length : undefined,
        groupIndex: batchGroupId ? i : undefined,
      };
      const mediaType = inferMediaType(att.fileName, att.mimeType);
      let result: Record<string, unknown>;
      switch (mediaType) {
        case "image":  result = await sendImageAction(ctx, mediaInput); break;
        case "video":  result = await sendVideoAction(ctx, mediaInput); break;
        case "audio":  result = await sendAudioAction(ctx, mediaInput); break;
        default:       result = await sendFileAction(ctx, mediaInput); break;
      }
      results.push(result);
    }
    return results;
  }

  // Non-E2EE: bundle all attachments into one FCA message
  return ctx.mediaService.sendFiles(ctx.requireApi(), {
    threadId: input.threadId,
    attachments: input.attachments.map((a: SendAttachmentItem) => ({ data: a.data, fileName: a.fileName })),
    caption: input.caption,
    replyToMessageId: input.replyToMessageId,
  });
}

export async function sendStickerAction(ctx: ActionContext, input: SendStickerInput): Promise<Record<string, unknown>> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (e2eeConnected && isE2EE) {
    if (input.threadId.includes("@g.us") || input.threadId.includes(".g.")) {
      throw new Error("E2EE group sticker send is not implemented yet");
    }
    return sendE2EEStickerDM(ctx, input);
  }
  return ctx.mediaService.sendSticker(ctx.requireApi(), input);
}

/**
 * Send a platform (pack) sticker on an E2EE DM thread. A reference
 * sticker carries no uploaded media: the StickerTransport names the
 * sticker by ID and the MessageApplication metadata carries the
 * sticker dataclass JSON, mirroring native sends.
 */
async function sendE2EEStickerDM(ctx: ActionContext, input: SendStickerInput): Promise<Record<string, unknown>> {
  const e2eeSocket = ctx.requireE2EESocket();
  const e2eeClient = ctx.e2eeService.getClient();
  const selfJid = ctx.getSelfE2EEJid();
  const toJid = normalizeDMThreadToJid(input.threadId);
  const messageId = String(BigInt(Math.floor(Math.random() * 1e15)));

  const stickerId = String(input.stickerId);
  const consumerApp = e2eeClient.buildReferenceStickerMessage({
    stickerId,
    width: input.width,
    height: input.height,
    isAnimated: input.isAnimated,
  });
  const stickerMeta = JSON.stringify({
    sticker: {
      ...(input.stickerPackId ? { sticker_pack_id: input.stickerPackId } : {}),
      sticker_id: stickerId,
      is_unlockable: false,
      media_template_key_id: null,
    },
  });
  const replyTo = input.replyToMessageId
    ? { messageId: input.replyToMessageId, chatJid: toJid, senderJid: toJid }
    : undefined;
  const { messageApp, frankingTag } = e2eeClient.buildMessageApplication(consumerApp, replyTo, undefined, stickerMeta);

  const devicePayload = e2eeClient.buildMessageTransport({
    messageApp,
    backupDirective: { messageId, actionType: "UPSERT" },
  });
  const selfDevicePayload = e2eeClient.buildMessageTransport({
    messageApp,
    dsm: { destinationJid: toJid, phash: "" },
    backupDirective: { messageId, actionType: "UPSERT" },
  });

  const participantNodes: Buffer[] = [];
  const deviceJids = uniqueJids(await ctx.e2eeHandler.getDeviceList([toJid, toBareMessengerJid(selfJid)]));
  if (deviceJids.length === 0) {
    logger.warn("sendStickerAction", `No E2EE devices discovered for ${toJid}; sending empty participant list`);
  }

  for (const deviceJid of deviceJids) {
    if (sameMessengerDevice(deviceJid, selfJid)) continue;

    try {
      if (!(await e2eeClient.hasSession(deviceJid))) {
        logger.info("sendStickerAction", `Establishing new session with ${deviceJid}`);
        const bundle = await ctx.e2eeHandler.getPreKeyBundle(deviceJid);
        await e2eeClient.establishSession(deviceJid, bundle);
      }

      const payload = sameMessengerUser(deviceJid, selfJid)
        ? selfDevicePayload
        : devicePayload;
      const encrypted = await e2eeClient.encryptDevicePayload(deviceJid, selfJid, payload);

      participantNodes.push(encodeNode("to", { jid: deviceJid }, [
        encodeNode("enc", { v: "3", type: encrypted.type, mediatype: "sticker" }, encrypted.ciphertext),
      ]));
    } catch (err) {
      logger.error("sendStickerAction", `Failed to encrypt E2EE sticker fanout to ${deviceJid}:`, err);
    }
  }

  const msgNode = encodeNode("message", { to: toJid, type: "media", id: messageId }, [
    encodeNode("participants", {}, participantNodes),
    encodeNode("franking", {}, [
      encodeNode("franking_tag", {}, frankingTag),
    ]),
    encodeNode("trace", {}, [
      encodeNode("request_id", {}, Buffer.from(randomUUID().replace(/-/g, ""), "hex")),
    ]),
  ]);

  await e2eeSocket.sendFrame(marshalBinary(msgNode));
  ctx.outgoingE2EECache.remember({
    kind: "dm",
    chatJid: toJid,
    messageId,
    messageType: "sticker",
    messageApp,
    frankingTag,
    createdAtMs: now(),
  });
  logger.info("sendStickerAction", `E2EE sticker ${stickerId} sent to ${toJid} with ${participantNodes.length} devices`);
  return { messageId, timestampMs: now() };
}

export async function downloadMediaAction(ctx: ActionContext, input: DownloadMediaInput): Promise<Buffer> {
  return ctx.mediaService.downloadMedia(input);
}
