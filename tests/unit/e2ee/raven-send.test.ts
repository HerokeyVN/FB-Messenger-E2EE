import { describe, it, expect } from "@jest/globals";
import {
  encodeRavenImageMessage,
  encodeRavenVideoMessage,
  encodeArmadilloMessageApplication,
  decodeMessageApplication,
  decodeArmadillo,
  decodeImageTransport,
  decodeVideoTransport,
} from "../../../src/e2ee/message/message-builder.ts";
import type { MediaFields } from "../../../src/models/e2ee.ts";

const media: MediaFields = {
  mimeType: "image/jpeg",
  fileSHA256: Buffer.alloc(32, 7),
  fileLength: 1234,
  mediaKey: Buffer.alloc(32, 8),
  fileEncSHA256: Buffer.alloc(32, 9),
  directPath: "/mms/image",
  width: 640,
  height: 480,
};

function unwrapRaven(appBytes: Buffer): any {
  const { messageApp } = encodeArmadilloMessageApplication(appBytes);
  const app = decodeMessageApplication(messageApp);
  const armadilloBytes = app?.payload?.subProtocol?.armadillo?.payload;
  expect(Buffer.isBuffer(armadilloBytes)).toBe(true);
  const arm = decodeArmadillo(armadilloBytes);
  return arm?.payload?.content?.ravenMessageMsgr;
}

describe("Raven (view-once) send encoding", () => {
  it("encodes an image as a VIEW_ONCE Raven message carrying the image transport", () => {
    const raven = unwrapRaven(encodeRavenImageMessage(media));
    expect(raven).toBeDefined();
    expect(raven.ephemeralType).toBe("VIEW_ONCE");
    expect(raven.imageMessage?.version).toBe(1);

    const transport = decodeImageTransport(raven.imageMessage.payload);
    const integral = transport?.integral?.transport?.integral;
    expect(Buffer.from(integral.fileSHA256).equals(media.fileSHA256)).toBe(true);
    expect(transport?.ancillary?.width).toBe(640);
    expect(transport?.ancillary?.height).toBe(480);
  });

  it("encodes a video as a Raven message carrying the video transport", () => {
    const raven = unwrapRaven(encodeRavenVideoMessage({ ...media, mimeType: "video/mp4", seconds: 3 }));
    expect(raven).toBeDefined();
    expect(raven.ephemeralType).toBe("VIEW_ONCE");
    expect(raven.videoMessage?.version).toBe(1);

    const transport = decodeVideoTransport(raven.videoMessage.payload);
    const integral = transport?.integral?.transport?.integral;
    expect(Buffer.from(integral.fileSHA256).equals(media.fileSHA256)).toBe(true);
  });

  it("honors an explicit ephemeral type (ALLOW_REPLAY)", () => {
    const raven = unwrapRaven(encodeRavenImageMessage(media, 1));
    expect(raven.ephemeralType).toBe("ALLOW_REPLAY");
  });
});
