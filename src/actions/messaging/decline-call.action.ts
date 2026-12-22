import type { ActionContext } from "../../core/action-context.ts";
import type { DeclineCallInput } from "../../models/call.ts";
import { encodeCallEventNotification } from "../../e2ee/transport/binary/stanzas.ts";

/**
 * Decline an incoming E2EE call by sending a call_event notification
 * back over the E2EE socket, mirroring the started event's fields.
 */
export async function declineCallAction(
  ctx: ActionContext,
  input: DeclineCallInput
): Promise<void> {
  const socket = ctx.requireE2EESocket();
  const selfJid = ctx.getSelfE2EEJid();

  const frame = encodeCallEventNotification({
    fromJid: selfJid,
    toJid: input.jid,
    callType: input.callType,
    eventType: "declined",
    actorJid: selfJid,
    jid: input.jid,
    parentId: input.parentId,
    serverInfoData: input.serverInfoData,
  });

  await socket.sendFrame(frame);
}
