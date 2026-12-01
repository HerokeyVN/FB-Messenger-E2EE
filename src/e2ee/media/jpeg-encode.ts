/**
 * Minimal baseline JPEG encoder (JFIF, 4:2:0, quality-scaled standard
 * tables), sufficient for transcoding PNG image uploads into the JPEG
 * blobs receiving clients render. Zero dependencies: the encoder is a
 * direct implementation of the ISO 10918-1 baseline process with the
 * Annex K Huffman and quantization tables.
 */

const QUANT_LUMA = Int32Array.from([
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
]);

const QUANT_CHROMA = Int32Array.from([
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
]);

const ZIGZAG = Int32Array.from([
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
]);

interface HuffTable {
  bits: Uint8Array;
  vals: Uint8Array;
}

const DC_LUMA: HuffTable = {
  bits: Uint8Array.from([0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]),
  vals: Uint8Array.from([
    0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07,
    0x08, 0x09, 0x0a, 0x0b,
  ]),
};
const DC_CHROMA: HuffTable = {
  bits: Uint8Array.from([0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]),
  vals: Uint8Array.from([
    0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07,
    0x08, 0x09, 0x0a, 0x0b,
  ]),
};
const AC_LUMA: HuffTable = {
  bits: Uint8Array.from([0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d]),
  vals: Uint8Array.from([
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
    0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
    0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
    0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
    0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
    0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
    0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
    0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
    0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
    0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
    0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
    0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
    0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
    0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
    0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
    0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
    0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
  ]),
};
const AC_CHROMA: HuffTable = {
  bits: Uint8Array.from([0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77]),
  vals: Uint8Array.from([
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
    0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
    0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
    0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
    0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
    0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
    0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
    0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
    0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
    0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
    0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
    0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
    0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
    0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
    0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
    0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
    0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
    0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
    0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
    0xf9, 0xfa,
  ]),
};

interface HuffCodes {
  code: Int32Array;
  size: Int32Array;
}

function buildCodes(table: HuffTable): HuffCodes {
  const code = new Int32Array(256);
  const size = new Int32Array(256);
  let k = 0;
  let codeVal = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < table.bits[len - 1]!; i++) {
      const symbol = table.vals[k++]!;
      code[symbol] = codeVal;
      size[symbol] = len;
      codeVal++;
    }
    codeVal <<= 1;
  }
  return { code, size };
}

class BitWriter {
  private bytes: number[] = [];
  private acc = 0;
  private count = 0;

  write(code: number, size: number): void {
    this.acc = (this.acc << size) | (code & ((1 << size) - 1));
    this.count += size;
    while (this.count >= 8) {
      const byte = (this.acc >> (this.count - 8)) & 0xff;
      this.bytes.push(byte);
      if (byte === 0xff) this.bytes.push(0);
      this.count -= 8;
    }
    this.acc &= (1 << this.count) - 1;
  }

  writeBits(value: number, size: number): void {
    if (size > 0) this.write(value, size);
  }

  finish(): Buffer {
    if (this.count > 0) {
      const pad = 8 - this.count;
      const byte = ((this.acc << pad) | ((1 << pad) - 1)) & 0xff;
      this.bytes.push(byte);
      if (byte === 0xff) this.bytes.push(0);
      this.acc = 0;
      this.count = 0;
    }
    return Buffer.from(this.bytes);
  }
}

const COS = new Float64Array(8 * 8);
for (let u = 0; u < 8; u++) {
  for (let x = 0; x < 8; x++) {
    COS[u * 8 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

function fdctQuantize(block: Float64Array, quant: Int32Array, out: Int32Array): void {
  const tmp = new Float64Array(64);
  for (let u = 0; u < 8; u++) {
    for (let y = 0; y < 8; y++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) sum += block[y * 8 + x]! * COS[u * 8 + x]!;
      tmp[u * 8 + y] = sum * (u === 0 ? Math.SQRT1_2 : 1);
    }
  }
  const raster = new Float64Array(64);
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) sum += tmp[u * 8 + y]! * COS[v * 8 + y]!;
      const coef = sum * (v === 0 ? Math.SQRT1_2 : 1) * 0.25;
      raster[v * 8 + u] = coef;
    }
  }
  // Emit in zigzag order: out[k] is the coefficient at raster position
  // ZIGZAG[k], quantized by that position's table entry.
  for (let k = 0; k < 64; k++) {
    const rasterIdx = ZIGZAG[k]!;
    out[k] = Math.round(raster[rasterIdx]! / quant[rasterIdx]!);
  }
}

function scaleQuant(base: Int32Array, quality: number): Int32Array {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  return Int32Array.from(base, (v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

function magnitudeBits(value: number): number {
  let v = Math.abs(value);
  let n = 0;
  while (v > 0) {
    n++;
    v >>= 1;
  }
  return n;
}

function encodeBlock(
  writer: BitWriter,
  coeffs: Int32Array,
  prevDc: number,
  dcCodes: HuffCodes,
  acCodes: HuffCodes,
): number {
  const diff = coeffs[0]! - prevDc;
  const size = magnitudeBits(diff);
  writer.write(dcCodes.code[size]!, dcCodes.size[size]!);
  if (size > 0) {
    writer.writeBits(diff >= 0 ? diff : diff + (1 << size) - 1, size);
  }
  let run = 0;
  for (let i = 1; i < 64; i++) {
    if (coeffs[i]! === 0) {
      run++;
      continue;
    }
    while (run > 15) {
      writer.write(acCodes.code[0xf0]!, acCodes.size[0xf0]!);
      run -= 16;
    }
    const sz = magnitudeBits(coeffs[i]!);
    const symbol = (run << 4) | sz;
    writer.write(acCodes.code[symbol]!, acCodes.size[symbol]!);
    writer.writeBits(coeffs[i]! >= 0 ? coeffs[i]! : coeffs[i]! + (1 << sz) - 1, sz);
    run = 0;
  }
  if (run > 0) {
    writer.write(acCodes.code[0x00]!, acCodes.size[0x00]!);
  }
  return coeffs[0]!;
}


function segment(marker: number, payload: Buffer): Buffer {
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2, 0);
  return Buffer.concat([Buffer.from([0xff, marker]), len, payload]);
}

function dhtSegment(tableClass: number, id: number, table: HuffTable): Buffer {
  const payload = Buffer.concat([
    Buffer.from([(tableClass << 4) | id]),
    Buffer.from(table.bits),
    Buffer.from(table.vals),
  ]);
  return segment(0xc4, payload);
}

/**
 * Encode RGB pixels (3 bytes per pixel, row-major) as a baseline JPEG.
 * Chroma is subsampled 4:2:0. Dimensions are padded by edge replication.
 */
export function encodeJpeg(rgb: Buffer, width: number, height: number, quality = 88): Buffer {
  const quantLuma = scaleQuant(QUANT_LUMA, quality);
  const quantChroma = scaleQuant(QUANT_CHROMA, quality);

  const paddedW = Math.ceil(width / 16) * 16;
  const paddedH = Math.ceil(height / 16) * 16;
  const yPlane = new Float64Array(paddedW * paddedH);
  const cbPlane = new Float64Array(paddedW * paddedH);
  const crPlane = new Float64Array(paddedW * paddedH);

  for (let y = 0; y < paddedH; y++) {
    const sy = Math.min(y, height - 1);
    for (let x = 0; x < paddedW; x++) {
      const sx = Math.min(x, width - 1);
      const src = (sy * width + sx) * 3;
      const r = rgb[src] ?? 0;
      const g = rgb[src + 1] ?? 0;
      const b = rgb[src + 2] ?? 0;
      const dst = y * paddedW + x;
      yPlane[dst] = 0.299 * r + 0.587 * g + 0.114 * b;
      cbPlane[dst] = -0.16873589 * r - 0.33126411 * g + 0.5 * b + 128;
      crPlane[dst] = 0.5 * r - 0.41868759 * g - 0.08131241 * b + 128;
    }
  }

  // 4:2:0 box downsample of the chroma planes.
  const cw = paddedW / 2;
  const ch = paddedH / 2;
  const cbDown = new Float64Array(cw * ch);
  const crDown = new Float64Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const src = (2 * y) * paddedW + 2 * x;
      cbDown[y * cw + x] = (cbPlane[src]! + cbPlane[src + 1]! + cbPlane[src + paddedW]! + cbPlane[src + paddedW + 1]!) / 4;
      crDown[y * cw + x] = (crPlane[src]! + crPlane[src + 1]! + crPlane[src + paddedW]! + crPlane[src + paddedW + 1]!) / 4;
    }
  }

  const dcLumaCodes = buildCodes(DC_LUMA);
  const acLumaCodes = buildCodes(AC_LUMA);
  const dcChromaCodes = buildCodes(DC_CHROMA);
  const acChromaCodes = buildCodes(AC_CHROMA);

  const writer = new BitWriter();
  const block = new Float64Array(64);
  const coeffs = new Int32Array(64);
  let prevDcY = 0;
  let prevDcCb = 0;
  let prevDcCr = 0;

  const encodePlaneBlock = (
    plane: Float64Array,
    planeWidth: number,
    bx: number,
    by: number,
    quant: Int32Array,
    dcCodes: HuffCodes,
    acCodes: HuffCodes,
    prevDc: number,
  ): number => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        block[y * 8 + x] = plane[(by * 8 + y) * planeWidth + bx * 8 + x]! - 128;
      }
    }
    fdctQuantize(block, quant, coeffs);
    return encodeBlock(writer, coeffs, prevDc, dcCodes, acCodes);
  };

  for (let mcuY = 0; mcuY < paddedH / 16; mcuY++) {
    for (let mcuX = 0; mcuX < paddedW / 16; mcuX++) {
      for (let by = 0; by < 2; by++) {
        for (let bx = 0; bx < 2; bx++) {
          prevDcY = encodePlaneBlock(yPlane, paddedW, mcuX * 2 + bx, mcuY * 2 + by, quantLuma, dcLumaCodes, acLumaCodes, prevDcY);
        }
      }
      prevDcCb = encodePlaneBlock(cbDown, cw, mcuX, mcuY, quantChroma, dcChromaCodes, acChromaCodes, prevDcCb);
      prevDcCr = encodePlaneBlock(crDown, cw, mcuX, mcuY, quantChroma, dcChromaCodes, acChromaCodes, prevDcCr);
    }
  }
  const entropy = writer.finish();

  const dqt = (id: number, quant: Int32Array): Buffer => {
    const ordered = Uint8Array.from(ZIGZAG, (raster) => quant[raster] ?? 0);
    return segment(0xdb, Buffer.concat([Buffer.from([id]), Buffer.from(ordered)]));
  };

  const sofPayload = Buffer.alloc(15);
  sofPayload[0] = 8; // precision
  sofPayload.writeUInt16BE(height, 1);
  sofPayload.writeUInt16BE(width, 3);
  sofPayload[5] = 3; // components
  sofPayload[6] = 1; sofPayload[7] = 0x22; sofPayload[8] = 0; // Y: 2x2 sampling, quant 0
  sofPayload[9] = 2; sofPayload[10] = 0x11; sofPayload[11] = 1; // Cb: 1x1, quant 1
  sofPayload[12] = 3; sofPayload[13] = 0x11; sofPayload[14] = 1; // Cr

  const sosPayload = Buffer.from([
    3,
    1, 0x00, // Y: DC 0, AC 0
    2, 0x11, // Cb: DC 1, AC 1
    3, 0x11, // Cr
    0, 63, 0, // Ss, Se, Ah/Al
  ]);

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0])),
    dqt(0, quantLuma),
    dqt(1, quantChroma),
    segment(0xc0, sofPayload),
    dhtSegment(0, 0, DC_LUMA),
    dhtSegment(1, 0, AC_LUMA),
    dhtSegment(0, 1, DC_CHROMA),
    dhtSegment(1, 1, AC_CHROMA),
    segment(0xda, sosPayload),
    entropy,
    Buffer.from([0xff, 0xd9]),
  ]);
}
