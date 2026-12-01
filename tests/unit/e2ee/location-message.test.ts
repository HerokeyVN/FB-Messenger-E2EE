import { encodeLocationXMA } from "../../../src/e2ee/message/builders/armadillo-application.ts";
import { decodeArmadillo } from "../../../src/e2ee/message/codecs/protobuf-codecs.ts";

describe("Armadillo XMA location card", () => {
  it("round-trips target type, CTA native URL and texts", () => {
    const bytes = encodeLocationXMA({
      latitude: 10.830149,
      longitude: 106.688268,
      title: "Ben Thanh",
      address: "District 1",
    });
    const decoded = decodeArmadillo(bytes);
    const xma = decoded.payload.content.extendedContentMessage;
    expect(xma.targetType).toBe(2003);
    expect(xma.targetID).toBe("");
    expect(xma.xmaLayoutType).toBe(0);
    expect(xma.ctas).toHaveLength(1);
    expect(xma.ctas[0].buttonType).toBe(11);
    expect(xma.ctas[0].nativeURL).toBe(
      "messenger://location_share?lat=10.830149&long=106.688268",
    );
    expect(xma.titleText).toBe("Ben Thanh");
    expect(xma.subtitleText).toBe("District 1");
    expect(xma.overlayIconGlyph).toBe(5);
  });

  it("defaults the title and omits the subtitle without an address", () => {
    const decoded = decodeArmadillo(encodeLocationXMA({ latitude: 21.0278, longitude: 105.8342 }));
    const xma = decoded.payload.content.extendedContentMessage;
    expect(xma.titleText).toBe("Pinned location");
    expect(xma.subtitleText).toBeUndefined();
  });

  it("formats negative coordinates in the native URL", () => {
    const decoded = decodeArmadillo(encodeLocationXMA({ latitude: -33.8688, longitude: 151.2093 }));
    const xma = decoded.payload.content.extendedContentMessage;
    expect(xma.ctas[0].nativeURL).toBe(
      "messenger://location_share?lat=-33.8688&long=151.2093",
    );
  });
});

describe("XMA location preview transport", () => {
  it("mirrors the native preview shape and rides as SubProtocol v2", async () => {
    const { encodeLocationPreviewTransport } = await import(
      "../../../src/e2ee/message/builders/consumer-application.ts"
    );
    const { decodeImageTransport } = await import(
      "../../../src/e2ee/message/codecs/protobuf-codecs.ts"
    );
    const media = {
      mimeType: "image/jpeg",
      fileSHA256: Buffer.alloc(32, 1),
      fileLength: 4242,
      mediaKey: Buffer.alloc(32, 2),
      fileEncSHA256: Buffer.alloc(32, 3),
      directPath: "/v/t801.0/preview.enc",
      objectId: "object-123",
      mediaKeyTimestamp: 1796124345,
      width: 545,
      height: 280,
      scansSidecar: Buffer.alloc(10, 9),
      scanLengths: [4240],
    } as any;
    const transportBytes = encodeLocationPreviewTransport(media);
    const img = decodeImageTransport(transportBytes);
    const common = img.integral.transport;
    expect(common.integral.fileSHA256).toEqual(Buffer.alloc(32, 1));
    expect(common.integral.directPath).toBe("/v/t801.0/preview.enc");
    // Native preview ancillary: mimetype + object ID only.
    expect(common.ancillary.mimetype).toBe("image/jpeg");
    expect(common.ancillary.objectID).toBe("object-123");
    expect(common.ancillary.fileLength).toBeUndefined();
    expect(common.ancillary.thumbnail).toBeUndefined();
    expect(img.ancillary.height).toBe(280);
    expect(img.ancillary.width).toBe(545);
    expect(img.ancillary.scansSidecar).toEqual(Buffer.alloc(10, 9));
    expect(img.ancillary.scanLengths).toBeUndefined();
    expect(img.ancillary.hdType).toBeUndefined();

    const decoded = decodeArmadillo(
      encodeLocationXMA({ latitude: 10.832705, longitude: 106.688061, previewTransport: transportBytes }),
    );
    const previews = decoded.payload.content.extendedContentMessage.previews;
    expect(previews).toHaveLength(1);
    expect(previews[0].version).toBe(2);
    expect(previews[0].payload).toEqual(transportBytes);
  });
});
