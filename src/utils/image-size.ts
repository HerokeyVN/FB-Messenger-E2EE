import { Buffer } from "node:buffer";

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * Probe pixel dimensions from raw image bytes (PNG / JPEG / GIF / WebP).
 * Header-only parsing, no dependencies. Returns undefined for unknown or
 * truncated data so callers can fall back to caller-provided dimensions.
 */
export function probeImageSize(data: Buffer): ImageSize | undefined {
  if (data.length >= 24 && isPng(data)) return pngSize(data);
  if (data.length >= 10 && isGif(data)) return gifSize(data);
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xd8) return jpegSize(data);
  if (data.length >= 30 && isWebP(data)) return webpSize(data);
  return undefined;
}

function isPng(d: Buffer): boolean {
  return (
    d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47 &&
    d[4] === 0x0d && d[5] === 0x0a && d[6] === 0x1a && d[7] === 0x0a &&
    d.toString("ascii", 12, 16) === "IHDR"
  );
}

function pngSize(d: Buffer): ImageSize {
  return { width: d.readUInt32BE(16), height: d.readUInt32BE(20) };
}

function isGif(d: Buffer): boolean {
  const sig = d.toString("ascii", 0, 6);
  return sig === "GIF87a" || sig === "GIF89a";
}

function gifSize(d: Buffer): ImageSize {
  return { width: d.readUInt16LE(6), height: d.readUInt16LE(8) };
}

function jpegSize(d: Buffer): ImageSize | undefined {
  let offset = 2; // skip SOI
  while (offset + 9 <= d.length) {
    if (d[offset] !== 0xff) return undefined;
    const marker = d[offset + 1]!;
    // SOF0 / SOF1 / SOF2 carry the frame dimensions
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = d.readUInt16BE(offset + 5);
      const width = d.readUInt16BE(offset + 7);
      return { width, height };
    }
    // Standalone markers without a length segment
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 4 > d.length) return undefined;
    const segmentLength = d.readUInt16BE(offset + 2);
    if (segmentLength < 2) return undefined;
    offset += 2 + segmentLength;
  }
  return undefined;
}

function isWebP(d: Buffer): boolean {
  return d.toString("ascii", 0, 4) === "RIFF" && d.toString("ascii", 8, 12) === "WEBP";
}

function webpSize(d: Buffer): ImageSize | undefined {
  const chunk = d.toString("ascii", 12, 16);
  if (chunk === "VP8X" && d.length >= 30) {
    const width = 1 + (d[24]! | (d[25]! << 8) | (d[26]! << 16));
    const height = 1 + (d[27]! | (d[28]! << 8) | (d[29]! << 16));
    return { width, height };
  }
  if (chunk === "VP8L" && d.length >= 25) {
    const bits = d.readUInt32LE(21);
    const width = 1 + (bits & 0x3fff);
    const height = 1 + ((bits >> 14) & 0x3fff);
    return { width, height };
  }
  if (chunk === "VP8 " && d.length >= 30) {
    // Lossy: frame tag (3) + magic 9d 01 2a (3), then 14-bit dims at 26/28
    const width = d.readUInt16LE(26) & 0x3fff;
    const height = d.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  return undefined;
}

/**
 * Return the PNG with any trailing bytes after the IEND chunk removed.
 * Some clients refuse to display PNGs that carry extra data after IEND,
 * so image uploads are normalized to end exactly at IEND. Non-PNG input
 * (or a PNG whose chunk walk fails) is returned unchanged.
 */
export function trimPngTrailingData(data: Buffer): Buffer {
  const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 8 || !SIGNATURE.every((b, i) => data[i] === b)) return data;

  let offset = 8;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > data.length) return data;
    if (type === "IEND") {
      return chunkEnd < data.length ? data.subarray(0, chunkEnd) : data;
    }
    offset = chunkEnd;
  }
  return data;
}
