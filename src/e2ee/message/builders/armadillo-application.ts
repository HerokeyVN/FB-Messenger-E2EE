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
