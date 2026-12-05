import { jest, describe, it, expect } from "@jest/globals";
import { EventEmitter } from "node:events";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as protobuf from "protobufjs";
import { extractChatDeletes } from "../../../src/e2ee/message/metadata-sync.ts";
import { decodeArmadillo } from "../../../src/e2ee/message/codecs/protobuf-codecs.ts";
import { EventMapper } from "../../../src/controllers/event-mapper.ts";

describe("extractChatDeletes", () => {
  it("extracts a group chat delete whose id already carries a server part", () => {
    const msg = {
      payload: {
        applicationData: {
          metadataSync: {
            actions: [
              { actionTimestamp: "1733500000", chatAction: { chatID: "1805602490133470@g.us", chatDelete: {} } },
            ],
          },
        },
      },
    };
    expect(extractChatDeletes(msg)).toEqual([
      { chatJid: "1805602490133470@g.us", actionTimestampMs: 1733500000000 },
    ]);
  });

  it("appends @msgr to a bare DM id and keeps millisecond timestamps as-is", () => {
    const msg = {
      payload: {
        applicationData: {
          metadataSync: {
            actions: [
              { actionTimestamp: 1733500000123, chatAction: { chatID: "100042415119261", chatDelete: {} } },
            ],
          },
        },
      },
    };
    expect(extractChatDeletes(msg)).toEqual([
      { chatJid: "100042415119261@msgr", actionTimestampMs: 1733500000123 },
    ]);
  });

  it("ignores archive/read/message actions and malformed entries", () => {
    const msg = {
      payload: {
        applicationData: {
          metadataSync: {
            actions: [
              { chatAction: { chatID: "111@g.us", chatArchive: { archived: true } } },
              { chatAction: { chatID: "222@g.us", chatRead: { read: true } } },
              { messageAction: { key: {}, messageDelete: {} } },
              { chatAction: { chatDelete: {} } },
              { chatAction: { chatID: "  ", chatDelete: {} } },
            ],
          },
        },
      },
    };
    expect(extractChatDeletes(msg)).toEqual([]);
  });

  it("returns [] for messages without a metadata sync payload", () => {
    expect(extractChatDeletes(null)).toEqual([]);
    expect(extractChatDeletes({})).toEqual([]);
    expect(extractChatDeletes({ payload: { content: { messageText: { text: "hi" } } } })).toEqual([]);
  });

  it("round-trips through the real Armadillo protobuf encoding", () => {
    const protoDir = join(dirname(fileURLToPath(import.meta.url)), "../../../proto");
    const root = new ((protobuf as any).default?.Root || protobuf.Root)();
    root.resolvePath = (_origin: string, target: string) => join(protoDir, target);
    root.loadSync(["WACommon.proto", "ArmadilloApplication.proto"]);
    const ArmadilloType = root.lookupType("waArmadilloApplication.Armadillo");
    const bytes = Buffer.from(
      ArmadilloType.encode(
        ArmadilloType.fromObject({
          payload: {
            applicationData: {
              metadataSync: {
                actions: [
                  { actionTimestamp: 1733500000, chatAction: { chatID: "123456789", chatDelete: {} } },
                  { actionTimestamp: 1733500001, chatAction: { chatID: "555@g.us", chatArchive: { archived: true } } },
                ],
              },
            },
          },
        })
      ).finish()
    );
    const decoded = decodeArmadillo(bytes);
    expect(extractChatDeletes(decoded)).toEqual([
      { chatJid: "123456789@msgr", actionTimestampMs: 1733500000000 },
    ]);
  });
});

describe("EventMapper e2ee_chat_delete", () => {
  function makeMapper() {
    const eventBus = new EventEmitter();
    const mapper = new EventMapper(
      eventBus,
      { normalizeAttachment: (item: unknown) => item } as any,
      { markConnected: jest.fn() } as any
    );
    return { eventBus, mapper };
  }

  it("maps a DM chat delete to the bare thread id", (done) => {
    const { eventBus, mapper } = makeMapper();
    eventBus.on("e2ee_chat_delete", (data: any) => {
      expect(data.threadId).toBe("100042415119261");
      expect(data.chatJid).toBe("100042415119261.0@msgr");
      expect(data.senderId).toBe("100065353513096");
      expect(data.timestampMs).toBe(1733500000000);
      done();
    });
    mapper.emitMappedEvent({
      type: "e2ee_chat_delete",
      data: {
        threadId: "100042415119261@msgr",
        chatJid: "100042415119261@msgr",
        senderJid: "100065353513096.0@msgr",
        senderId: "100065353513096",
        timestampMs: 1733500000000,
      },
    });
  });

  it("keeps the group JID as thread id for group chat deletes", (done) => {
    const { eventBus, mapper } = makeMapper();
    eventBus.on("e2ee_chat_delete", (data: any) => {
      expect(data.threadId).toBe("1805602490133470@g.us");
      expect(data.chatJid).toBe("1805602490133470@g.us");
      done();
    });
    mapper.emitMappedEvent({
      type: "e2ee_chat_delete",
      data: {
        chatJid: "1805602490133470@g.us",
        senderJid: "100065353513096.0@msgr",
        senderId: "100065353513096",
        timestampMs: 1733500000000,
      },
    });
  });
});
