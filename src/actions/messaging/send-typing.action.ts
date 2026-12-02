import type { ActionContext } from "../../core/action-context.ts";
import type { TypingInput } from "../../models/messaging.ts";
import { normalizeDMThreadToJid } from "../../e2ee/application/fanout-planner.ts";
import { encodeChatState } from "../../e2ee/transport/binary/stanzas.ts";
import { logger } from "../../utils/logger.ts";

export async function sendTypingAction(ctx: ActionContext, input: TypingInput): Promise<void> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (isE2EE && e2eeConnected) {
    // E2EE threads: typing is a WA chatstate stanza over the Noise socket.
    // Best-effort: a socket problem must never surface as an error.
    try {
      const e2eeSocket = ctx.requireE2EESocket();
      const isGroup = input.threadId.includes("@g.us") || input.threadId.includes(".g.");
      const toJid = isGroup ? input.threadId : normalizeDMThreadToJid(input.threadId);
      await e2eeSocket.sendFrame(encodeChatState(ctx.getSelfE2EEJid(), toJid, input.isTyping ? "composing" : "paused"));
    } catch (err) {
      logger.debug("sendTypingAction", "E2EE chatstate skipped:", err);
    }
    return;
  }

  // Non-E2EE threads: FCA typing. Also best-effort: FCA typing needs a live
  // MQTT client on the api instance, which embedders may not run
  // (listenFca: false), so failures are swallowed instead of thrown.
  try {
    await ctx.messagingService.sendTyping(ctx.requireApi(), input);
  } catch (err) {
    logger.debug("sendTypingAction", "FCA typing skipped:", err);
  }
}
