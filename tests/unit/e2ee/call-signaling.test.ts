import {
  ThriftType,
  decodeThriftStruct,
  encodeThriftStruct,
  getNumberField,
  getStringField,
} from "../../src/e2ee/transport/dgw/thrift-compact.ts";
import {
  CallSignalType,
  buildCallSignal,
  buildDeclineSignal,
  decodeCallSignal,
} from "../../src/e2ee/transport/dgw/call-signaling.ts";
import { buildDGWUrl } from "../../src/e2ee/transport/dgw/dgw-socket.ts";

describe("thrift compact codec", () => {
  it("round-trips mixed field types", () => {
    const encoded = encodeThriftStruct([
      { id: 1, type: ThriftType.I32, value: 5 },
      { id: 2, type: ThriftType.BINARY, value: "ROOM:123" },
      { id: 4, type: ThriftType.I16, value: 1 },
      { id: 8, type: ThriftType.I64, value: 27 },
      { id: 22, type: ThriftType.SET, value: [] },
    ]);

    const decoded = decodeThriftStruct(encoded);

    expect(getNumberField(decoded, 1)).toBe(5);
    expect(getStringField(decoded, 2)).toBe("ROOM:123");
    expect(getNumberField(decoded, 4)).toBe(1);
    expect(getNumberField(decoded, 8)).toBe(27);
  });
});

describe("call signaling", () => {
  it("builds and decodes a decline signal", () => {
    const payload = buildDeclineSignal({
      roomId: "ROOM:1178838808173482",
      serverInfoData: "A".repeat(44),
      selfId: "100065353513096",
      deviceId: "796622043",
    });

    const decoded = decodeCallSignal(payload);

    expect(decoded?.type).toBe(CallSignalType.LEAVE);
    expect(decoded?.roomId).toBe("ROOM:1178838808173482");
    expect(decoded?.serverInfoData).toBe("A".repeat(44));
  });

  it("decodes a ring signal", () => {
    const payload = buildCallSignal({
      type: CallSignalType.RING,
      roomId: "ROOM:1",
      messageId: "42",
      serverInfoData: "B".repeat(44),
      selfId: "100065353513096",
      deviceId: "796622043",
    });

    const decoded = decodeCallSignal(payload);

    expect(decoded?.type).toBe(CallSignalType.RING);
    expect(decoded?.messageId).toBe("42");
  });

  it("returns null for garbage", () => {
    expect(decodeCallSignal(Buffer.from([1, 2, 3]))).toBeNull();
  });
});

describe("buildDGWUrl", () => {
  it("puts the account id in x-dgw-uuid", () => {
    const url = buildDGWUrl("rpsignaling", {
      userId: "100065353513096",
      deviceId: "device-uuid",
      regionHint: "HIL",
      loggingId: "log-uuid",
    });

    expect(url).toContain("gateway.facebook.com/ws/rpsignaling");
    expect(url).toContain("x-dgw-uuid=100065353513096");
    expect(url).toContain("x-dgw-regionhint=HIL");
    expect(url).toContain("x-dgw-app-useUnifiedStream=true");
  });
});
