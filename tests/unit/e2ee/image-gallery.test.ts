import { describe, it, expect } from "@jest/globals";
import {
  decodeArmadillo,
  decodeConsumerApplication,
  decodeImageTransport,
  decodeMessageApplication,
  encodeArmadilloApplication,
  encodeImageGalleryMessage,
  encodeImageMessage,
} from "../../../src/e2ee/message/message-builder.ts";
import type { MediaFields } from "../../../src/e2ee/message/message-builder.ts";

function makeMedia(i: number): MediaFields {
  return {
    fileSHA256: Buffer.alloc(32, i + 1),
    fileLength: 1000 + i,
    mediaKey: Buffer.alloc(32, i + 11),
    fileEncSHA256: Buffer.alloc(32, i + 21),
    directPath: `/mms/gallery-${i}`,
    mimeType: "image/png",
    width: 640,
    height: 480,
    objectId: `object-${i}`,
    mediaKeyTimestamp: 1710000000,
  };
}

describe("image gallery (Armadillo) encoding", () => {
  it("encodes N images into one ImageGalleryMessage", () => {
    const media = [makeMedia(0), makeMedia(1), makeMedia(2)];
    const decoded = decodeArmadillo(encodeImageGalleryMessage(media));

    const images = decoded.payload.content.imageGalleryMessage.images;
    expect(images).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      const transport = decodeImageTransport(images[i].payload);
      expect(JSON.stringify(transport)).toContain(`/mms/gallery-${i}`);
    }
  });

  it("gallery entries are byte-identical to standalone image SubProtocols", () => {
    const media = [makeMedia(0), makeMedia(1)];
    const gallery = decodeArmadillo(encodeImageGalleryMessage(media));
    const images = gallery.payload.content.imageGalleryMessage.images;

    for (let i = 0; i < media.length; i++) {
      const standalone = decodeConsumerApplication(encodeImageMessage(media[i]!));
      const sub = standalone.payload.content.imageMessage.image;
      expect(images[i].version).toEqual(sub.version);
      expect(images[i].payload).toEqual(sub.payload);
    }
  });

  it("wraps the gallery in a MessageApplication armadillo subprotocol v1 with franking", () => {
    const { messageApp, frankingTag } = encodeArmadilloApplication(
      encodeImageGalleryMessage([makeMedia(0), makeMedia(1)]),
    );
    const decoded = decodeMessageApplication(messageApp);

    const sub = decoded.payload.subProtocol;
    expect(sub.consumerMessage).toBeUndefined();
    expect(sub.armadillo.version).toBe(1);

    const arm = decodeArmadillo(sub.armadillo.payload);
    expect(arm.payload.content.imageGalleryMessage.images).toHaveLength(2);

    expect(decoded.metadata.frankingKey).toHaveLength(32);
    expect(frankingTag).toHaveLength(32);
  });

  it("rejects an empty gallery", () => {
    expect(() => encodeImageGalleryMessage([])).toThrow();
  });
});
