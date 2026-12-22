import { jest, describe, it, expect } from "@jest/globals";
import { EventEmitter } from "node:events";
import { extractCallEvent } from "../../../src/e2ee/message/call-event.ts";
import { EventMapper } from "../../../src/controllers/event-mapper.ts";

describe("extractCallEvent", () => {
  it("parses a started call event", () => {
    const content = [
      {
        tag: "call_event",
        attrs: {
          call_type: "video",
          duration: "0",
          event_actor_id: "100042415119261.0@msgr",
          event_time: "1797957871503",
          event_type: "started",
          jid: "100042415119261.0@msgr",
          server_info_data: "opaque-blob",
        },
      },
    ];

    expect(extractCallEvent(content)).toEqual({
      callType: "video",
      eventType: "started",
      actorJid: "100042415119261.0@msgr",
      jid: "100042415119261.0@msgr",
      timestampMs: 1797957871503,
      durationSec: 0,
      serverInfoData: "opaque-blob",
    });
  });

  it("parses a missed call event with duration and parent id", () => {
    const content = [
      {
        tag: "call_event",
        attrs: {
          call_type: "voice",
          duration: "46",
          event_actor_id: "100042415119261.0@msgr",
          event_time: "1797957917048",
          event_type: "missed",
          jid: "100042415119261.0@msgr",
          parent_id: "7541181889446855",
          server_info_data: "opaque-blob",
        },
      },
    ];

    expect(extractCallEvent(content)).toEqual({
      callType: "voice",
      eventType: "missed",
      actorJid: "100042415119261.0@msgr",
      jid: "100042415119261.0@msgr",
      timestampMs: 1797957917048,
      durationSec: 46,
      parentId: "7541181889446855",
      serverInfoData: "opaque-blob",
    });
  });

  it("returns null when there is no call_event child", () => {
    expect(extractCallEvent([])).toBeNull();
    expect(extractCallEvent(undefined)).toBeNull();
    expect(extractCallEvent([{ tag: "other", attrs: {} }])).toBeNull();
  });
});

describe("EventMapper e2ee_call passthrough", () => {
  it("emits a normalized e2ee_call event", (done) => {
    const eventBus = new EventEmitter();
    const mapper = new EventMapper(
      eventBus,
      { normalizeAttachment: (item: unknown) => item } as any,
      { markConnected: jest.fn() } as any
    );

    eventBus.on("e2ee_call", (data: any) => {
      expect(data).toEqual({
        callType: "video",
        eventType: "started",
        actorJid: "100042415119261.0@msgr",
        actorId: "100042415119261",
        jid: "100042415119261.0@msgr",
        timestampMs: 1797957871503,
        durationSec: 0,
        serverInfoData: "opaque-blob",
      });
      done();
    });

    mapper.emitMappedEvent({
      type: "e2ee_call",
      data: {
        callType: "video",
        eventType: "started",
        actorJid: "100042415119261.0@msgr",
        actorId: "100042415119261",
        jid: "100042415119261.0@msgr",
        timestampMs: 1797957871503,
        durationSec: 0,
        serverInfoData: "opaque-blob",
      },
    });
  });
});
