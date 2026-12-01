import { ProtoWriter } from "../proto/proto-writer.ts";
import type { MediaFields } from "../../../models/e2ee.ts";
import { encodeImageSubProtocol, encodeVideoSubProtocol } from "./consumer-application.ts";

/** Raven ephemeral modes (ArmadilloApplication RavenMessage.EphemeralType). */
export const RAVEN_VIEW_ONCE = 0;
export const RAVEN_ALLOW_REPLAY = 1;
export const RAVEN_KEEP_IN_CHAT = 2;

function encodeRavenApplication(mediaField: 2 | 3, subProtocol: Buffer, ephemeralType: number): Buffer {
  // RavenMessage { ephemeralType = 1, imageMessage = 2, videoMessage = 3 }
  const raven = new ProtoWriter().varint(1, ephemeralType).bytes(mediaField, subProtocol).build();
  // ArmadilloApplication.Payload.Content { ravenMessageMsgr = 14 }
  const content = new ProtoWriter().bytes(14, raven).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}

/**
 * Encode an ArmadilloApplication carrying a single image as an ephemeral
 * (view-once) Raven message. The image travels as the same media
 * SubProtocol a normal image message uses, wrapped in RavenMessage.
 */
export function encodeRavenImageMessage(m: MediaFields, ephemeralType: number = RAVEN_VIEW_ONCE): Buffer {
  return encodeRavenApplication(2, encodeImageSubProtocol(m), ephemeralType);
}

/** Encode an ArmadilloApplication carrying a single video as a Raven message. */
export function encodeRavenVideoMessage(m: MediaFields, ephemeralType: number = RAVEN_VIEW_ONCE): Buffer {
  return encodeRavenApplication(3, encodeVideoSubProtocol(m), ephemeralType);
}

export interface LocationXMAOptions {
  latitude: number;
  longitude: number;
  /** Card title; native clients send a localized pinned-location label. */
  title?: string;
  /** Card subtitle, usually the reverse-geocoded address. */
  address?: string;
  /** Optional map snapshot ImageTransport bytes, shown atop the card. */
  previewTransport?: Buffer;
}

const LOCATION_TARGET_TYPE_V2 = 2003; // MSG_LOCATION_SHARING_V2
const CTA_BUTTON_OPEN_NATIVE = 11;
const OVERLAY_ICON_NONE = 5;

/**
 * Encode an ArmadilloApplication carrying a location share as an
 * extended-content (XMA) card - the shape the official app renders:
 * a CTA whose nativeURL carries the coordinates, plus title/subtitle
 * text. Content field 4 = ExtendedContentMessage.
 */
export function encodeLocationXMA(opts: LocationXMAOptions): Buffer {
  const nativeURL = `messenger://location_share?lat=${opts.latitude}&long=${opts.longitude}`;
  const cta = new ProtoWriter()
    .varint(1, CTA_BUTTON_OPEN_NATIVE)
    .string(4, nativeURL)
    .build();
  let xma = new ProtoWriter()
    .varint(2, LOCATION_TARGET_TYPE_V2)
    .string(4, "")
    .varint(6, 0) // XmaLayoutType.SINGLE
    .bytes(7, cta);
  if (opts.previewTransport) {
    // Previews travel as SubProtocol version 2 (media messages use 1).
    const preview = new ProtoWriter().bytes(1, opts.previewTransport).varint(2, 2).build();
    xma = xma.bytes(8, preview);
  }
  xma = xma.string(9, opts.title ?? "Pinned location");
  if (opts.address) xma = xma.string(10, opts.address);
  const xmaBytes = xma.varint(16, OVERLAY_ICON_NONE).build();
  const content = new ProtoWriter().bytes(4, xmaBytes).build();
  const payload = new ProtoWriter().bytes(1, content).build();
  return new ProtoWriter().bytes(1, payload).build();
}
