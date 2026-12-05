import type { ActionContext } from "../../core/action-context.ts";
import type { LeaveGroupInput } from "../../models/thread.ts";

export async function leaveGroupAction(ctx: ActionContext, input: LeaveGroupInput): Promise<void> {
  const isE2EE = ctx.isE2EEThreadId(input.threadId);
  const e2eeConnected = !!ctx.e2eeHandler && !!ctx.e2eeService.getClient();

  if (isE2EE) {
    if (!e2eeConnected) {
      throw new Error("Cannot leave an E2EE group while E2EE is not connected");
    }
    // E2EE groups leave over the WA protocol; a bare numeric id is the
    // group's id without its group-server suffix.
    const groupJid = input.threadId.includes("@") ? input.threadId : `${input.threadId}@g.us`;
    await ctx.e2eeHandler.leaveGroup(groupJid);
    return;
  }

  await ctx.threadService.leaveGroup(ctx.requireApi(), input);
}
