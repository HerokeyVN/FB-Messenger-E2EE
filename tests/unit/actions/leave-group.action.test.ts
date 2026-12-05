import { describe, it, expect, jest } from "@jest/globals";
import type { ActionContext } from "../../../src/core/action-context.ts";
import { leaveGroupAction } from "../../../src/actions/thread/leave-group.action.ts";

function makeCtx(opts: { e2ee: boolean; connected?: boolean }) {
  const handlerLeave = jest.fn(async (_groupJid: string) => {});
  const serviceLeave = jest.fn(async (..._args: unknown[]) => {});
  const ctx = {
    isE2EEThreadId: () => opts.e2ee,
    e2eeHandler: { leaveGroup: handlerLeave },
    e2eeService: { getClient: () => (opts.connected === false ? null : {}) },
    threadService: { leaveGroup: serviceLeave },
    requireApi: () => ({}),
  } as unknown as ActionContext;
  return { ctx, handlerLeave, serviceLeave };
}

describe("leaveGroupAction", () => {
  it("leaves an E2EE group over the WA protocol", async () => {
    const { ctx, handlerLeave, serviceLeave } = makeCtx({ e2ee: true });

    await leaveGroupAction(ctx, { threadId: "1805602490133470@g.us" });

    expect(handlerLeave).toHaveBeenCalledWith("1805602490133470@g.us");
    expect(serviceLeave).not.toHaveBeenCalled();
  });

  it("appends the group suffix to a bare E2EE group id", async () => {
    const { ctx, handlerLeave } = makeCtx({ e2ee: true });

    await leaveGroupAction(ctx, { threadId: "1805602490133470" });

    expect(handlerLeave).toHaveBeenCalledWith("1805602490133470@g.us");
  });

  it("throws for an E2EE group while E2EE is not connected", async () => {
    const { ctx, handlerLeave, serviceLeave } = makeCtx({ e2ee: true, connected: false });

    await expect(leaveGroupAction(ctx, { threadId: "1805602490133470@g.us" })).rejects.toThrow(
      "Cannot leave an E2EE group while E2EE is not connected",
    );
    expect(handlerLeave).not.toHaveBeenCalled();
    expect(serviceLeave).not.toHaveBeenCalled();
  });

  it("leaves a plain group through the FCA api", async () => {
    const { ctx, handlerLeave, serviceLeave } = makeCtx({ e2ee: false });

    await leaveGroupAction(ctx, { threadId: "7222397741187183" });

    expect(serviceLeave).toHaveBeenCalledTimes(1);
    expect(handlerLeave).not.toHaveBeenCalled();
  });
});
