import { inflateSync } from "node:zlib";

/**
 * Minimal PNG decoder producing RGBA pixels, sufficient for transcoding
 * PNG image uploads to JPEG. Supports color types 0 (grayscale), 2 (RGB),
 * 3 (palette), 4 (grayscale + alpha) and 6 (RGBA) at bit depths 1/2/4/8/16
 * (as applicable per type), tRNS transparency, and Adam7 interlacing.
 * Decompression uses the built-in zlib; no external dependencies.
 */

export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA, row-major, 4 bytes per pixel. */
  rgba: Buffer;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(data: Buffer): boolean {
  return data.length >= 8 && PNG_SIGNATURE.every((b, i) => data[i] === b);
}

function channelsFor(colorType: number): number {
  switch (colorType) {
    case 0: return 1;
    case 2: return 3;
    case 3: return 1;
    case 4: return 2;
    case 6: return 4;
    default: throw new Error(`Unsupported PNG color type ${colorType}`);
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Reverse PNG scanline filtering for one pass image held in `raw`. */
function unfilter(raw: Buffer, width: number, height: number, bytesPerRow: number, bpp: number): Buffer {
  const out = Buffer.alloc(bytesPerRow * height);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const rowStart = y * bytesPerRow;
    const prevStart = rowStart - bytesPerRow;
    for (let x = 0; x < bytesPerRow; x++) {
      const value = raw[src++]!;
      const left = x >= bpp ? out[rowStart + x - bpp]! : 0;
      const up = y > 0 ? out[prevStart + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? out[prevStart + x - bpp]! : 0;
      let recon: number;
      switch (filter) {
        case 0: recon = value; break;
        case 1: recon = value + left; break;
        case 2: recon = value + up; break;
        case 3: recon = value + ((left + up) >> 1); break;
        case 4: recon = value + paeth(left, up, upLeft); break;
        default: throw new Error(`Unsupported PNG filter type ${filter}`);
      }
      out[rowStart + x] = recon & 0xff;
    }
  }
  return out;
}

/** Read one sample (native bit depth) from an unfiltered pass row. */
function readSample(row: Buffer, bitDepth: number, sampleIndex: number): number {
  if (bitDepth === 8) return row[sampleIndex]!;
  if (bitDepth === 16) return row[sampleIndex * 2]! * 256 + row[sampleIndex * 2 + 1]!;
  // Sub-byte depths (1/2/4): samples packed MSB-first.
  const bitPos = sampleIndex * bitDepth;
  const byte = row[bitPos >> 3]!;
  const shift = 8 - bitDepth - (bitPos & 7);
  return (byte >> shift) & ((1 << bitDepth) - 1);
}

function scaleSample(value: number, bitDepth: number): number {
  if (bitDepth === 8) return value;
  if (bitDepth === 16) return value >> 8;
  return Math.round((value * 255) / ((1 << bitDepth) - 1));
}

const ADAM7: Array<[number, number, number, number]> = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

export function decodePng(data: Buffer): DecodedPng {
  if (!isPng(data)) throw new Error("Not a PNG file");

  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlace = 0;
  let palette: Buffer | undefined;
  let trns: Buffer | undefined;
  const idatParts: Buffer[] = [];

  let offset = 8;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8] ?? 8;
      colorType = body[9] ?? 6;
      interlace = body[12] ?? 0;
    } else if (type === "PLTE") {
      palette = Buffer.from(body);
    } else if (type === "tRNS") {
      trns = Buffer.from(body);
    } else if (type === "IDAT") {
      idatParts.push(Buffer.from(body));
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height) throw new Error("PNG missing IHDR");

  const channels = channelsFor(colorType);
  const bitsPerPixel = channels * bitDepth;
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const inflated = inflateSync(Buffer.concat(idatParts));

  const rgba = Buffer.alloc(width * height * 4);
  const passes = interlace === 1 ? ADAM7 : [[0, 0, 1, 1] as [number, number, number, number]];
  let srcOffset = 0;

  for (const [xStart, yStart, xStep, yStep] of passes) {
    const passWidth = Math.max(0, Math.ceil((width - xStart) / xStep));
    const passHeight = Math.max(0, Math.ceil((height - yStart) / yStep));
    if (passWidth === 0 || passHeight === 0) continue;
    const bytesPerRow = Math.ceil((passWidth * bitsPerPixel) / 8);
    const passRaw = inflated.subarray(srcOffset, srcOffset + (bytesPerRow + 1) * passHeight);
    srcOffset += (bytesPerRow + 1) * passHeight;
    const rows = unfilter(passRaw, passWidth, passHeight, bytesPerRow, bpp);

    for (let py = 0; py < passHeight; py++) {
      const row = rows.subarray(py * bytesPerRow, (py + 1) * bytesPerRow);
      const y = yStart + py * yStep;
      for (let px = 0; px < passWidth; px++) {
        const x = xStart + px * xStep;
        const out = (y * width + x) * 4;
        const base = px * channels;
        if (colorType === 3) {
          const index = readSample(row, bitDepth, px);
          const p = index * 3;
          rgba[out] = palette && p + 2 < palette.length ? (palette[p] ?? 0) : 0;
          rgba[out + 1] = palette && p + 2 < palette.length ? (palette[p + 1] ?? 0) : 0;
          rgba[out + 2] = palette && p + 2 < palette.length ? (palette[p + 2] ?? 0) : 0;
          rgba[out + 3] = trns && index < trns.length ? (trns[index] ?? 255) : 255;
        } else if (colorType === 0) {
          const grayNative = readSample(row, bitDepth, px);
          const gray = scaleSample(grayNative, bitDepth);
          rgba[out] = gray;
          rgba[out + 1] = gray;
          rgba[out + 2] = gray;
          const transparent = trns && trns.length >= 2 && grayNative === trns.readUInt16BE(0);
          rgba[out + 3] = transparent ? 0 : 255;
        } else {
          const r = scaleSample(readSample(row, bitDepth, base), bitDepth);
          const g = channels >= 3 ? scaleSample(readSample(row, bitDepth, base + 1), bitDepth) : r;
          const b = channels >= 3 ? scaleSample(readSample(row, bitDepth, base + 2), bitDepth) : r;
          let a = 255;
          if (colorType === 4) a = scaleSample(readSample(row, bitDepth, base + 1), bitDepth);
          if (colorType === 6) a = scaleSample(readSample(row, bitDepth, base + 3), bitDepth);
          if (trns && colorType === 2 && trns.length >= 6) {
            const rawR = readSample(row, bitDepth, base);
            const rawG = readSample(row, bitDepth, base + 1);
            const rawB = readSample(row, bitDepth, base + 2);
            if (rawR === trns.readUInt16BE(0) && rawG === trns.readUInt16BE(2) && rawB === trns.readUInt16BE(4)) a = 0;
          }
          rgba[out] = r;
          rgba[out + 1] = g;
          rgba[out + 2] = b;
          rgba[out + 3] = a;
        }
      }
    }
  }

  return { width, height, rgba };
}
