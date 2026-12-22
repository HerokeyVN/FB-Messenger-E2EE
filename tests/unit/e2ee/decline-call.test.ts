import { describe, it, expect } from "@jest/globals";
import {
  encodeCallEventNotification,
  unmarshal,
} from "../../../src/e2ee/transport/binary/wa-binary.ts";
import { extractCallEvent } from "../../../src/e2ee/message/call-event.ts";

describe("encodeCallEventNotification", () => {
  it("round-trips a declined call event through the binary codec", () => {
    const frame = encodeCallEventNotification({
      fromJid: "100065353513096.0@msgr",
      toJid: "100042415119261.0@msgr",
      callType: "video",
      eventType: "declined",
      actorJid: "100065353513096.0@msgr",
      jid: "100042415119261.0@msgr",
      parentId: "7541183135469392",
      serverInfoData: "opaque-blob",
    });

    const node = unmarshal(frame);

    expect(node.tag).toBe("notification");
    expect(node.attrs.type).toBe("fb:call");
    expect(node.attrs.to).toBe("100042415119261.0@msgr");

    const parsed = extractCallEvent(node.content);
    expect(parsed?.callType).toBe("video");
    expect(parsed?.eventType).toBe("declined");
    expect(parsed?.actorJid).toBe("100065353513096.0@msgr");
    expect(parsed?.parentId).toBe("7541183135469392");
    expect(parsed?.serverInfoData).toBe("opaque-blob");
  });
});
