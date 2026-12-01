import type { MediaFields } from "../../../models/e2ee.ts";
import { ProtoWriter } from "../proto/proto-writer.ts";
import { encodeImageSubProtocol } from "./consumer-application.ts";

// ArmadilloApplication encoding

/**
 * Encode an Armadillo image gallery message: ONE message carrying N images.
 *
 * Proto path (ArmadilloApplication.proto):
 *   Armadillo { payload = 1 }
 *   Payload   { content = 1 }
 *   Content   { imageGalleryMessage = 8 }
 *   ImageGalleryMessage { repeated WACommon.SubProtocol images = 1 }
 *
 * Each gallery entry is the exact WACommon.SubProtocol that a standalone
 * ConsumerApplication ImageMessage carries in its "image" field, so a photo
 * inside a gallery is byte-identical to the same photo sent on its own.
 * The gallery proto has no caption slot.
 */
export function encodeImageGalleryMessage(images: MediaFields[]): Buffer {
  if (images.length === 0) {
    throw new Error("Image gallery requires at least one image");
  }

  let gallery = new ProtoWriter();
  for (const m of images) {
    gallery = gallery.bytes(1, encodeImageSubProtocol(m));
  }

  const content = new ProtoWriter().bytes(8, gallery.build()).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}
