import { randomUUID } from "node:crypto";
import type { ActionContext } from "../../core/action-context.ts";
import type { SendLocationInput } from "../../models/messaging.ts";
import { encodeNode, marshal as marshalBinary } from "../../e2ee/transport/binary/wa-binary.ts";
import {
  buildParticipantListHash,
  normalizeDMThreadToJid,
  sameMessengerDevice,
  sameMessengerUser,
  toBareMessengerJid,
  uniqueJids,
} from "../../e2ee/application/fanout-planner.ts";
import { now } from "../../utils/fca-utils.ts";
import { logger } from "../../utils/logger.ts";

/**
 * Send a location pin. E2EE threads get an Armadillo extended-content
 * (XMA) location card over the Noise socket; other threads fall back
 * to the fca-unofficial location attachment.
 */
export async function sendLocationAction(
  ctx: ActionContext,
  input: SendLocationInput,
): Promise<string> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  let isE2EEConnected = true;
  try {
    ctx.requireE2EESocket();
  } catch {
    isE2EEConnected = false;
  }

  if (isE2EEConnected && isE2EE) {
    return sendE2EELocation(ctx, input);
  }

  const response = await ctx.messagingService.sendLocation(ctx.requireApi(), input);
  return String(response.messageId ?? response.messageID ?? "");
}

async function sendE2EELocation(ctx: ActionContext, input: SendLocationInput): Promise<string> {
  const e2eeSocket = ctx.requireE2EESocket();
  const e2eeClient = ctx.e2eeService.getClient();
  const selfJid = ctx.getSelfE2EEJid();
  const isGroup = input.threadId.includes("@g.us") || input.threadId.includes(".g.");
  const messageId = String(BigInt(Math.floor(Math.random() * 1e15)));

  let previewTransport: Buffer | undefined;
  if (input.previewImage) {
    try {
      const uploadConfig = await ctx.getMediaUploadConfig();
      const media = await e2eeClient.encryptAndUploadMedia(
        uploadConfig,
        input.previewImage,
        "image",
        "image/jpeg",
        async () => ctx.refreshMediaUploadConfig(),
      );
      previewTransport = e2eeClient.buildLocationPreviewTransport(media.mediaFields);
    } catch (err) {
      logger.warn("sendLocationAction", `Location preview upload failed, sending text-only card: ${err}`);
    }
  }

  const armadilloApp = e2eeClient.buildLocationXMA({
    latitude: input.latitude,
    longitude: input.longitude,
    title: input.name,
    address: input.address,
    previewTransport,
  });
  const { messageApp, frankingTag } = e2eeClient.buildArmadilloMessageApplication(armadilloApp);

  const frankingNode = encodeNode("franking", {}, [
    encodeNode("franking_tag", {}, frankingTag),
  ]);
  const traceNode = encodeNode("trace", {}, [
    encodeNode("request_id", {}, Buffer.from(randomUUID().replace(/-/g, ""), "hex")),
  ]);

  if (isGroup) {
    const groupJid = input.threadId;
    const memberJids = await ctx.e2eeHandler.getGroupParticipants(groupJid);
    const deviceUsers = uniqueJids([...memberJids, toBareMessengerJid(selfJid)]);
    const deviceJids = uniqueJids(await ctx.e2eeHandler.getDeviceList(deviceUsers))
      .filter((jid: string) => !sameMessengerDevice(jid, selfJid));

    const groupResult = await e2eeClient.encryptGroupMessageApplication(
      groupJid, selfJid, messageApp, messageId,
    );

    const participantNodes: Buffer[] = [];
    for (const deviceJid of deviceJids) {
      try {
        if (!(await e2eeClient.hasSession(deviceJid))) {
          const bundle = await ctx.e2eeHandler.getPreKeyBundle(deviceJid);
          await e2eeClient.establishSession(deviceJid, bundle);
        }
        const payload = sameMessengerUser(deviceJid, selfJid)
          ? groupResult.selfDevicePayload
          : groupResult.devicePayload;
        const skdmEnc = await e2eeClient.encryptDevicePayload(deviceJid, selfJid, payload);
        participantNodes.push(encodeNode("to", { jid: deviceJid }, [
          encodeNode("enc", { v: "3", type: skdmEnc.type }, skdmEnc.ciphertext),
        ]));
      } catch (err) {
        logger.error("sendLocationAction", `Failed to distribute location SKDM to ${deviceJid}:`, err);
      }
    }

    const phash = buildParticipantListHash(deviceJids);
    const msgNode = encodeNode("message", { to: groupJid, type: "text", id: messageId, phash }, [
      encodeNode("participants", {}, participantNodes),
      frankingNode,
      traceNode,
      encodeNode("enc", { v: "3", type: "skmsg" }, groupResult.groupCiphertext),
    ]);
    await e2eeSocket.sendFrame(marshalBinary(msgNode));

    ctx.outgoingE2EECache.remember({
      kind: "group",
      chatJid: groupJid,
      messageId,
      messageType: "location",
      messageApp,
      frankingTag,
      createdAtMs: now(),
    });
    logger.info("sendLocationAction", `E2EE group location sent to ${groupJid} with ${participantNodes.length} devices`);
    return messageId;
  }

  const toJid = normalizeDMThreadToJid(input.threadId);
  const devicePayload = e2eeClient.buildMessageTransport({ messageApp });
  const selfDevicePayload = e2eeClient.buildMessageTransport({
    messageApp,
    dsm: { destinationJid: toJid, phash: "" },
  });

  const participantNodes: Buffer[] = [];
  const deviceJids = uniqueJids(await ctx.e2eeHandler.getDeviceList([toJid, toBareMessengerJid(selfJid)]));

  for (const deviceJid of deviceJids) {
    if (sameMessengerDevice(deviceJid, selfJid)) continue;
    try {
      if (!(await e2eeClient.hasSession(deviceJid))) {
        const bundle = await ctx.e2eeHandler.getPreKeyBundle(deviceJid);
        await e2eeClient.establishSession(deviceJid, bundle);
      }
      const payload = sameMessengerUser(deviceJid, selfJid)
        ? selfDevicePayload
        : devicePayload;
      const encrypted = await e2eeClient.encryptDevicePayload(deviceJid, selfJid, payload);
      participantNodes.push(encodeNode("to", { jid: deviceJid }, [
        encodeNode("enc", { v: "3", type: encrypted.type }, encrypted.ciphertext),
      ]));
    } catch (err) {
      logger.error("sendLocationAction", `Failed to encrypt location to ${deviceJid}:`, err);
    }
  }

  const msgNode = encodeNode("message", { to: toJid, type: "text", id: messageId }, [
    encodeNode("participants", {}, participantNodes),
    frankingNode,
    traceNode,
  ]);
  await e2eeSocket.sendFrame(marshalBinary(msgNode));

  ctx.outgoingE2EECache.remember({
    kind: "dm",
    chatJid: toJid,
    messageId,
    messageType: "location",
    messageApp,
    frankingTag,
    createdAtMs: now(),
  });
  logger.info("sendLocationAction", `E2EE DM location sent to ${toJid} with ${participantNodes.length} devices`);
  return messageId;
}
