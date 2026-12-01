import { encodeReferenceStickerMessage } from "../../../src/e2ee/message/builders/consumer-application.ts";
import { encodeMessageApplication } from "../../../src/e2ee/message/builders/message-application.ts";
import {
  decodeConsumerApplication,
  decodeMessageApplication,
  decodeStickerTransport,
} from "../../../src/e2ee/message/codecs/protobuf-codecs.ts";

describe("reference (platform) sticker message", () => {
  it("round-trips the native reference shape", () => {
    const bytes = encodeReferenceStickerMessage({
      stickerId: "254595959337108",
      width: 168,
      height: 168,
    });
    const consumer = decodeConsumerApplication(bytes);
    const stickerSub = consumer.payload.content.stickerMessage.sticker;
    expect(stickerSub.version).toBe(1);
    const st = decodeStickerTransport(stickerSub.payload);
    expect(st.integral.transport.integral).toEqual({});
    expect(st.integral.transport.ancillary.mimetype).toBe("image/webp");
    expect(st.integral.transport.ancillary.thumbnail.thumbnailWidth).toBe(168);
    expect(st.integral.transport.ancillary.thumbnail.thumbnailHeight).toBe(168);
    expect(st.integral.receiverFetchID).toBe("254595959337108");
    expect(st.ancillary.height).toBe(168);
    expect(st.ancillary.width).toBe(168);
    expect(st.ancillary.isThirdParty).toBe(false);
    expect(st.ancillary.receiverFetchID).toBe("254595959337108");
  });

  it("omits the thumbnail descriptor and dimensions when unknown", () => {
    const consumer = decodeConsumerApplication(
      encodeReferenceStickerMessage({ stickerId: "12345" }),
    );
    const st = decodeStickerTransport(consumer.payload.content.stickerMessage.sticker.payload);
    expect(st.integral.transport.ancillary.thumbnail).toBeUndefined();
    expect(st.ancillary.height).toBeUndefined();
    expect(st.ancillary.width).toBeUndefined();
    expect(st.ancillary.receiverFetchID).toBe("12345");
  });

  it("stamps the sticker dataclass JSON into the application metadata", () => {
    const meta = JSON.stringify({
      sticker: {
        sticker_pack_id: "254593106004060",
        sticker_id: "254595959337108",
        is_unlockable: false,
        media_template_key_id: null,
      },
    });
    const app = encodeReferenceStickerMessage({ stickerId: "254595959337108" });
    const { messageApp } = encodeMessageApplication(app, undefined, undefined, meta);
    const decoded = decodeMessageApplication(messageApp);
    expect(decoded.metadata.readonlyMetadataDataclass).toBe(meta);
  });
});
