import { createHmac } from "node:crypto";

/**
 * JPEG scan segmentation + scans sidecar for image messages.
 *
 * Native Messenger clients attach `scanLengths` and `scansSidecar` to every
 * image transport (ImageTransport.Ancillary fields 4 and 3). The receiving
 * client refuses to render an image that lacks them, so both must be present
 * and correct.
 *
 * scanLengths: the JPEG is a sequence of scans (SOS segments). Walking the
 * markers, each scan ends where its entropy-coded data ends; scanLengths are
 * the successive differences of those end offsets, tiling the file from byte
 * 0 up to (but excluding) the 2-byte EOI marker.
 *
 * scansSidecar: over the upload blob (ciphertext + trailing 10-byte MAC),
 * split into chunks at the cumulative scan ends rounded up to a 16-byte
 * boundary (the final chunk runs to the end of the blob). Each chunk
 * contributes the first 10 bytes of HMAC-SHA256(macKey, prefix || chunk),
 * where the prefix is the IV for the first chunk and the 16 bytes of the
 * blob immediately preceding the chunk otherwise - the same sliding-window
 * construction used for video streaming sidecars.
 */

/** Return the scan lengths of a JPEG, or undefined when not a parseable JPEG. */
export function jpegScanLengths(data: Buffer): number[] | undefined {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return undefined;

  const entropyEnds: number[] = [];
  const n = data.length;
  let pos = 0;
  while (pos + 1 < n) {
    if (data[pos] !== 0xff) {
      pos++;
      continue;
    }
    const marker = data[pos + 1]!;
    if (marker === 0x00 || marker === 0xff) {
      pos++;
      continue;
    }
    if (marker === 0xd9) break; // EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      pos += 2; // standalone markers (TEM, RSTn, SOI)
      continue;
    }
    if (pos + 4 > n) return undefined;
    const segLen = data.readUInt16BE(pos + 2);
    if (segLen < 2) return undefined;
    if (marker === 0xda) {
      // SOS: header, then entropy-coded data until the next real marker.
      let p = pos + 2 + segLen;
      if (p > n) return undefined;
      while (p + 1 < n) {
        if (data[p] === 0xff) {
          const next = data[p + 1]!;
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            p += 2; // escaped 0xFF or restart marker: part of the entropy data
            continue;
          }
          break;
        }
        p++;
      }
      entropyEnds.push(p);
      pos = p;
      continue;
    }
    pos += 2 + segLen;
  }

  if (entropyEnds.length === 0) return undefined;
  const lengths: number[] = [];
  let prev = 0;
  for (const end of entropyEnds) {
    lengths.push(end - prev);
    prev = end;
  }
  return lengths;
}

/** Chunk size of the video streaming sidecar: 64 KiB of the upload blob. */
export const STREAMING_CHUNK_SIZE = 65536;

/**
 * Compute the streaming sidecar for a video upload blob: the same
 * sliding-window HMAC construction as the scans sidecar, but over fixed
 * 64 KiB chunks of the blob (ciphertext + trailing MAC, exactly as
 * uploaded). Native clients attach it to every video transport
 * (VideoTransport.Ancillary field 6); receivers use it to progressively
 * render the video while it downloads.
 */
export function computeStreamingSidecar(
  dataToUpload: Buffer,
  iv: Buffer,
  macKey: Buffer,
): Buffer {
  const parts: Buffer[] = [];
  let start = 0;
  while (start < dataToUpload.length) {
    const end = Math.min(start + STREAMING_CHUNK_SIZE, dataToUpload.length);
    const prefix = start === 0 ? iv : dataToUpload.subarray(start - 16, start);
    const h = createHmac("sha256", macKey);
    h.update(prefix);
    h.update(dataToUpload.subarray(start, end));
    parts.push(h.digest().subarray(0, 10));
    start = end;
  }
  return Buffer.concat(parts);
}

/**
 * Compute the scans sidecar for an image upload blob.
 * `dataToUpload` is ciphertext + trailing MAC, exactly as uploaded.
 */
export function computeScansSidecar(
  dataToUpload: Buffer,
  iv: Buffer,
  macKey: Buffer,
  scanLengths: number[],
): Buffer {
  const ends: number[] = [];
  let acc = 0;
  for (const len of scanLengths) {
    acc += len;
    ends.push(Math.ceil(acc / 16) * 16);
  }
  const parts: Buffer[] = [];
  for (let i = 0; i < ends.length; i++) {
    const start = i === 0 ? 0 : ends[i - 1]!;
    const end = i === ends.length - 1 ? dataToUpload.length : ends[i]!;
    const prefix = i === 0 ? iv : dataToUpload.subarray(start - 16, start);
    const h = createHmac("sha256", macKey);
    h.update(prefix);
    h.update(dataToUpload.subarray(start, end));
    parts.push(h.digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}
