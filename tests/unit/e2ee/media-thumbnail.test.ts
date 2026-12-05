import { describe, it, expect } from "@jest/globals";
import {
  decodeConsumerApplication,
  decodeImageTransport,
  decodeVideoTransport,
  encodeImageMessage,
  encodeVideoMessage,
} from "../../../src/e2ee/message/message-builder.ts";
import { probeImageSize } from "../../../src/utils/image-size.ts";
import type { MediaFields } from "../../../src/e2ee/message/message-builder.ts";

const media: MediaFields = {
  mimeType: "image/png",
  fileSHA256: Buffer.alloc(32, 1),
  fileLength: 12345,
  mediaKey: Buffer.alloc(32, 2),
  fileEncSHA256: Buffer.alloc(32, 3),
  directPath: "/mms/direct-path",
  width: 640,
  height: 480,
  objectId: "object-123",
  mediaKeyTimestamp: 1710000000,
};

describe("media thumbnail encoding (native parity)", () => {
  it("carries a DownloadableThumbnail mirroring the main file", () => {
    const decoded = decodeConsumerApplication(encodeImageMessage(media));
    const transport = decodeImageTransport(decoded.payload.content.imageMessage.image.payload);
    const common = transport.integral.transport;

    const thumb = common.ancillary.thumbnail;
    expect(thumb.thumbnailWidth).toBe(640);
    expect(thumb.thumbnailHeight).toBe(480);

    const dt = thumb.downloadableThumbnail;
    expect(dt).toBeDefined();
    expect(dt.fileSHA256).toEqual(media.fileSHA256);
    expect(dt.fileEncSHA256).toEqual(media.fileEncSHA256);
    expect(dt.directPath).toBe(media.directPath);
    expect(dt.mediaKey).toEqual(media.mediaKey);
    expect(dt.mediaKeyTimestamp).toBe(media.mediaKeyTimestamp);
    expect(dt.objectID).toBe("object-123");

    expect(transport.ancillary).toMatchObject({ width: 640, height: 480 });
  });

  it("omits the thumbnail when dimensions are unknown", () => {
    const { width, height, ...noDims } = media;
    const decoded = decodeConsumerApplication(encodeImageMessage(noDims as MediaFields));
    const transport = decodeImageTransport(decoded.payload.content.imageMessage.image.payload);
    expect(transport.integral.transport.ancillary.thumbnail).toBeUndefined();
  });
});

describe("probeImageSize", () => {
  it("reads PNG IHDR dimensions", () => {
    // Minimal PNG: signature + IHDR chunk header with 640x480
    const png = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
    png.writeUInt32BE(13, 8);
    png.write("IHDR", 12, "ascii");
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(480, 20);
    expect(probeImageSize(png)).toEqual({ width: 640, height: 480 });
  });

  it("reads JPEG SOF0 dimensions", () => {
    const jpeg = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x10, // APP0, length 16
      ...Buffer.alloc(14),
      0xff, 0xc0, 0x00, 0x11, 0x08, // SOF0, length 17, precision 8
      0x04, 0x38, // height 1080
      0x09, 0x24, // width 2340
      0x03, // components
      ...Buffer.alloc(9),
      0xff, 0xd9,
    ]);
    expect(probeImageSize(jpeg)).toEqual({ width: 2340, height: 1080 });
  });

  it("reads GIF header dimensions", () => {
    const gif = Buffer.alloc(10);
    gif.write("GIF89a", 0, "ascii");
    gif.writeUInt16LE(320, 6);
    gif.writeUInt16LE(200, 8);
    expect(probeImageSize(gif)).toEqual({ width: 320, height: 200 });
  });

  it("returns undefined for unknown data", () => {
    expect(probeImageSize(Buffer.from("not an image at all"))).toBeUndefined();
    expect(probeImageSize(Buffer.alloc(0))).toBeUndefined();
  });
});

describe("video transport encoding (native parity)", () => {
  const videoMedia: MediaFields = {
    ...media,
    mimeType: "video/mp4",
    streamingSidecar: Buffer.alloc(20, 5),
  };

  it("carries the streaming sidecar and explicit isHd=false", () => {
    const decoded = decodeConsumerApplication(encodeVideoMessage(videoMedia));
    const transport = decodeVideoTransport(decoded.payload.content.videoMessage.video.payload);
    expect(transport.ancillary.sidecar).toEqual(Buffer.alloc(20, 5));
    expect(transport.ancillary.isHd).toBe(false);
  });

  it("points the DownloadableThumbnail at a separately uploaded thumbnail", () => {
    const withThumb: MediaFields = {
      ...videoMedia,
      thumbnailFileSHA256: Buffer.alloc(32, 11),
      thumbnailFileEncSHA256: Buffer.alloc(32, 12),
      thumbnailDirectPath: "/mms/thumb-path",
      thumbnailMediaKey: Buffer.alloc(32, 13),
      thumbnailObjectId: "thumb-obj",
      thumbnailMediaKeyTimestamp: 1710000999,
      thumbnailWidth: 320,
      thumbnailHeight: 180,
    };
    const decoded = decodeConsumerApplication(encodeVideoMessage(withThumb));
    const transport = decodeVideoTransport(decoded.payload.content.videoMessage.video.payload);
    const thumb = transport.integral.transport.ancillary.thumbnail;
    expect(thumb.thumbnailWidth).toBe(320);
    expect(thumb.thumbnailHeight).toBe(180);
    const dt = thumb.downloadableThumbnail;
    expect(dt.fileSHA256).toEqual(Buffer.alloc(32, 11));
    expect(dt.fileEncSHA256).toEqual(Buffer.alloc(32, 12));
    expect(dt.directPath).toBe("/mms/thumb-path");
    expect(dt.mediaKey).toEqual(Buffer.alloc(32, 13));
    expect(dt.mediaKeyTimestamp).toBe(1710000999);
    expect(dt.objectID).toBe("thumb-obj");
  });
});
