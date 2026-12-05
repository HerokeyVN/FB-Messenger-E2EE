import type { ActionContext } from "../../core/action-context.ts";
import type { BlockUserInput } from "../../models/messaging.ts";

export async function blockUserAction(ctx: ActionContext, input: BlockUserInput): Promise<void> {
  await ctx.threadService.changeBlockedStatus(ctx.requireApi(), input, true);
}
