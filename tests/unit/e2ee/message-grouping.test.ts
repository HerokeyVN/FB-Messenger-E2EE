import { encodeMessageApplication } from "../../../src/e2ee/message/builders/message-application.ts";
import { encodeTextMessage } from "../../../src/e2ee/message/builders/consumer-application.ts";
import { decodeMessageApplication } from "../../../src/e2ee/message/codecs/protobuf-codecs.ts";

describe("MessageApplication grouping metadata", () => {
  it("stamps groupID/groupSize/groupIndex into metadata", () => {
    const consumer = encodeTextMessage("hi");
    const { messageApp } = encodeMessageApplication(consumer, undefined, {
      groupId: "CA352C0C-4E77-419E-8E61-58BA280339E0",
      groupSize: 3,
      groupIndex: 1,
    });
    const decoded = decodeMessageApplication(messageApp);
    expect(decoded.metadata.groupID).toBe("CA352C0C-4E77-419E-8E61-58BA280339E0");
    expect(decoded.metadata.groupSize).toBe(3);
    expect(decoded.metadata.groupIndex).toBe(1);
  });

  it("omits grouping fields for standalone messages", () => {
    const consumer = encodeTextMessage("hi");
    const { messageApp } = encodeMessageApplication(consumer);
    const decoded = decodeMessageApplication(messageApp);
    expect(decoded.metadata.groupID).toBeUndefined();
    expect(decoded.metadata.groupSize).toBeUndefined();
    expect(decoded.metadata.groupIndex).toBeUndefined();
  });
});
