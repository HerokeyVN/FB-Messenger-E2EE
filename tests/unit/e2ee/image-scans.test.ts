import { createHmac } from "node:crypto";
import { jpegScanLengths, computeScansSidecar, computeStreamingSidecar } from "../../../src/e2ee/media/image-scans.ts";
import { expandMediaKey } from "../../../src/e2ee/media/media-crypto.ts";
import { encodeImageMessage } from "../../../src/e2ee/message/builders/consumer-application.ts";
import { decodeConsumerApplication, decodeImageTransport } from "../../../src/e2ee/message/codecs/protobuf-codecs.ts";

// Small progressive JPEG (64x48 gradient), generated with PIL.
const PROGRESSIVE_JPEG_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAwAEADASIAAhEBAxEB/8QAGQABAAIDAAAAAAAAAAAAAAAABAIDBQYH/8QAGQEBAQADAQAAAAAAAAAAAAAABQMCBAcG/9oADAMBAAIQAxAAAAHmqEozwMhSLoFSlGwgZCU3Q1dCUD86MhKdhAqUougZCapJYVCUanODISm6BUKqkkaSUeQZ/8QAFxAAAwEAAAAAAAAAAAAAAAAAAAECIf/aAAgBAQABBQJQKBQKBQKBQKBQKBQKBQKBQKBQKBQKBQKBQKRQKBQKBQKBSVooFAoFAoFJWigUCgUCgUlaKBQf/8QAFxEBAQEBAAAAAAAAAAAAAAAAAwASEf/aAAgBAwEBPwE2jaNo2jaNo2gTUbRtAmoV5f/EABwRAAMAAgMBAAAAAAAAAAAAAAACBAExAxJBE//aAAgBAgEBPwFRRRRRRSu5JE7NvzAopXckidm35g5aHof6cmz/xAAYEAADAQEAAAAAAAAAAAAAAAAgITEQQP/aAAgBAQAGPwLvUNQ1N//EABgQAAMBAQAAAAAAAAAAAAAAACBB4RBA/9oACAEBAAE/Ie+qqqqqqquqrTQ6q00OqtNNr//aAAwDAQACAAMAAAAQNzlbO4mNMawG/8QAGBEBAAMBAAAAAAAAAAAAAAAAAQAQESD/2gAIAQMBAT8Q7qqkWF0iwgECf//EAB0RAQEAAQQDAAAAAAAAAAAAAAEAURExgcFhodH/2gAIAQIBAT8QUpSlKVvcXI/MvcpW9xcj0Ze5Kmq9GDxf/8QAGRAAAgMBAAAAAAAAAAAAAAAAAAEhMWER/9oACAEBAAE/EMjIyKoKoKoMjIqgqgyMjIyMiqDIyMiqCqCqDISl18SUtsqgqgyMjIyEpdfElLbOn5NKMjIyKoKoEpdfElLbOn5NKKoKoKoMjISl18SVtnT8mlGRkf/Z";
const EXPECTED_SCAN_LENGTHS = [297, 90, 52, 67, 41, 54, 23, 46, 65, 121];

describe("jpegScanLengths", () => {
  it("tiles a progressive JPEG by scan entropy ends", () => {
    const data = Buffer.from(PROGRESSIVE_JPEG_B64, "base64");
    const lengths = jpegScanLengths(data);
    expect(lengths).toEqual(EXPECTED_SCAN_LENGTHS);
    // Tiles cover the whole file except the 2-byte EOI marker.
    expect(lengths!.reduce((a, b) => a + b, 0)).toBe(data.length - 2);
  });

  it("returns undefined for non-JPEG data", () => {
    expect(jpegScanLengths(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBeUndefined();
    expect(jpegScanLengths(Buffer.from("not an image"))).toBeUndefined();
    expect(jpegScanLengths(Buffer.alloc(0))).toBeUndefined();
  });
});

describe("computeScansSidecar", () => {
  it("matches the verified sliding-window HMAC construction", () => {
    const mediaKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
    const { iv, macKey } = expandMediaKey(mediaKey, "image");
    const dataToUpload = Buffer.from(Array.from({ length: 100 }, (_, i) => (i * 7 + 3) % 256));
    const sidecar = computeScansSidecar(dataToUpload, iv, macKey, [40, 30]);
    expect(sidecar.toString("hex")).toBe("332cfcda069af3fd773f0cee0fc7e996167f3167");
  });

  it("emits 10 bytes per scan", () => {
    const mediaKey = Buffer.alloc(32, 7);
    const { iv, macKey } = expandMediaKey(mediaKey, "image");
    const sidecar = computeScansSidecar(Buffer.alloc(500, 1), iv, macKey, [100, 100, 100]);
    expect(sidecar.length).toBe(30);
  });
});

describe("encodeImageMessage with scan fields", () => {
  const baseFields = {
    mimeType: "image/jpeg",
    fileSHA256: Buffer.alloc(32, 1),
    fileLength: 858,
    mediaKey: Buffer.alloc(32, 2),
    fileEncSHA256: Buffer.alloc(32, 3),
    directPath: "/v/test.enc",
    width: 64,
    height: 48,
  };

  function decodeAncillary(encoded: Buffer) {
    const consumer = decodeConsumerApplication(encoded);
    const sub = consumer.payload.content.imageMessage.image;
    const transport = decodeImageTransport(Buffer.from(sub.payload));
    return transport.ancillary;
  }

  it("writes scansSidecar + scanLengths into the image ancillary", () => {
    const scansSidecar = Buffer.alloc(100, 9);
    const encoded = encodeImageMessage({ ...baseFields, scansSidecar, scanLengths: EXPECTED_SCAN_LENGTHS });
    const ancillary = decodeAncillary(encoded);
    expect(Buffer.from(ancillary.scansSidecar).equals(scansSidecar)).toBe(true);
    expect(ancillary.scanLengths).toEqual(EXPECTED_SCAN_LENGTHS);
    expect(ancillary.width).toBe(64);
    expect(ancillary.height).toBe(48);
  });

  it("omits scan fields when not provided", () => {
    const ancillary = decodeAncillary(encodeImageMessage({ ...baseFields }));
    expect(ancillary.scansSidecar).toBeUndefined();
    expect(ancillary.scanLengths).toBeUndefined();
  });

  it("always writes hdType NONE explicitly like the native client", () => {
    const ancillary = decodeAncillary(encodeImageMessage({ ...baseFields }));
    expect(ancillary.hdType).toBe("NONE");
  });

  it("always includes the caption field on image messages (empty when no caption)", () => {
    const consumer = decodeConsumerApplication(encodeImageMessage({ ...baseFields }));
    expect(consumer.payload.content.imageMessage.caption).toBeDefined();
    const withCaption = decodeConsumerApplication(encodeImageMessage({ ...baseFields, caption: "hi" }));
    expect(withCaption.payload.content.imageMessage.caption.text).toBe("hi");
  });
});

describe("computeStreamingSidecar", () => {
  it("emits 10 bytes per 64 KiB chunk", () => {
    const mediaKey = Buffer.alloc(32, 9);
    const { iv, macKey } = expandMediaKey(mediaKey, "video");
    expect(computeStreamingSidecar(Buffer.alloc(100, 1), iv, macKey).length).toBe(10);
    expect(computeStreamingSidecar(Buffer.alloc(65536, 1), iv, macKey).length).toBe(10);
    expect(computeStreamingSidecar(Buffer.alloc(65537, 1), iv, macKey).length).toBe(20);
    expect(computeStreamingSidecar(Buffer.alloc(200000, 1), iv, macKey).length).toBe(40);
  });

  it("chains HMAC over the sliding window", () => {
    const mediaKey = Buffer.from(Array.from({ length: 32 }, (_, i) => 255 - i));
    const { iv, macKey } = expandMediaKey(mediaKey, "video");
    const blob = Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 13 + 5) % 256));
    const sidecar = computeStreamingSidecar(blob, iv, macKey);

    const h1 = createHmac("sha256", macKey);
    h1.update(iv);
    h1.update(blob.subarray(0, 65536));
    expect(sidecar.subarray(0, 10)).toEqual(h1.digest().subarray(0, 10));

    const h2 = createHmac("sha256", macKey);
    h2.update(blob.subarray(65536 - 16, 65536));
    h2.update(blob.subarray(65536));
    expect(sidecar.subarray(10, 20)).toEqual(h2.digest().subarray(0, 10));
  });
});
