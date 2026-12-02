import { jest } from "@jest/globals";
import type { ActionContext } from "../../../src/core/action-context.ts";
import { sendTypingAction } from "../../../src/actions/messaging/send-typing.action.ts";
import { unmarshal } from "../../../src/e2ee/transport/binary/wa-binary.ts";

describe("sendTypingAction", () => {
  function makeCtx(overrides: Record<string, unknown> = {}): any {
    return {
      isE2EEThreadId: jest.fn<any>().mockReturnValue(true),
      e2eeHandler: {},
      e2eeService: { getClient: jest.fn<any>().mockReturnValue({}) },
      requireE2EESocket: jest.fn<any>().mockReturnValue({ sendFrame: jest.fn<any>().mockResolvedValue(undefined) }),
      getSelfE2EEJid: jest.fn<any>().mockReturnValue("999.7@msgr"),
      requireApi: jest.fn<any>().mockReturnValue({ fake: "api" }),
      messagingService: { sendTyping: jest.fn<any>().mockResolvedValue(undefined) },
      ...overrides,
    } as unknown as ActionContext;
  }

  it("sends a composing chatstate over the E2EE socket for E2EE threads", async () => {
    const ctx = makeCtx();
    await sendTypingAction(ctx, { threadId: "1234567890", isTyping: true });
    const socket = ctx.requireE2EESocket();
    expect(socket.sendFrame).toHaveBeenCalledTimes(1);
    const node: any = unmarshal(socket.sendFrame.mock.calls[0][0]);
    expect(node.tag).toBe("chatstate");
    expect(node.attrs).toMatchObject({ from: "999.7@msgr", to: "1234567890.0@msgr" });
    const children = Array.isArray(node.content) ? node.content : [];
    expect(children[0].tag).toBe("composing");
    expect(ctx.messagingService.sendTyping).not.toHaveBeenCalled();
  });

  it("sends a paused chatstate when typing stops", async () => {
    const ctx = makeCtx();
    await sendTypingAction(ctx, { threadId: "1234567890.0@msgr", isTyping: false });
    const socket = ctx.requireE2EESocket();
    const node: any = unmarshal(socket.sendFrame.mock.calls[0][0]);
    const children = Array.isArray(node.content) ? node.content : [];
    expect(children[0].tag).toBe("paused");
  });

  it("keeps the group JID as-is for E2EE groups", async () => {
    const ctx = makeCtx();
    await sendTypingAction(ctx, { threadId: "555@g.us", isTyping: true });
    const socket = ctx.requireE2EESocket();
    const node: any = unmarshal(socket.sendFrame.mock.calls[0][0]);
    expect(node.attrs.to).toBe("555@g.us");
  });

  it("swallows socket errors instead of throwing", async () => {
    const ctx = makeCtx({
      requireE2EESocket: jest.fn<any>().mockImplementation(() => { throw new Error("E2EE not connected"); }),
    });
    await expect(sendTypingAction(ctx, { threadId: "1234567890", isTyping: true })).resolves.toBeUndefined();
  });

  it("delegates to FCA typing for non-E2EE threads", async () => {
    const ctx = makeCtx({ isE2EEThreadId: jest.fn<any>().mockReturnValue(false) });
    await sendTypingAction(ctx, { threadId: "777", isTyping: true });
    expect(ctx.messagingService.sendTyping).toHaveBeenCalledWith({ fake: "api" }, { threadId: "777", isTyping: true });
  });

  it("swallows FCA typing failures (no MQTT client) instead of throwing", async () => {
    const ctx = makeCtx({
      isE2EEThreadId: jest.fn<any>().mockReturnValue(false),
      messagingService: { sendTyping: jest.fn<any>().mockRejectedValue(new Error("MQTT client is not connected. Call listenMqtt first.")) },
    });
    await expect(sendTypingAction(ctx, { threadId: "777", isTyping: true })).resolves.toBeUndefined();
  });
});
