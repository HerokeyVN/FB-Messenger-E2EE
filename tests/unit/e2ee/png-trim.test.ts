import { trimPngTrailingData } from "../../../src/utils/image-size.ts";

function chunk(type: string, payload: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(payload.length, 0);
  return Buffer.concat([len, Buffer.from(type, "ascii"), payload, Buffer.alloc(4)]);
}

function minimalPng(): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    chunk("IDAT", Buffer.from([1, 2, 3])),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("trimPngTrailingData", () => {
  it("removes bytes after the IEND chunk", () => {
    const png = minimalPng();
    const dirty = Buffer.concat([png, Buffer.from("trailing junk data")]);
    const trimmed = trimPngTrailingData(dirty);
    expect(trimmed.length).toBe(png.length);
    expect(trimmed.equals(png)).toBe(true);
  });

  it("returns a clean PNG unchanged", () => {
    const png = minimalPng();
    expect(trimPngTrailingData(png).equals(png)).toBe(true);
  });

  it("returns non-PNG input unchanged", () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect(trimPngTrailingData(jpg).equals(jpg)).toBe(true);
  });

  it("returns a truncated PNG unchanged", () => {
    const png = minimalPng();
    const truncated = png.subarray(0, png.length - 4);
    expect(trimPngTrailingData(Buffer.from(truncated)).length).toBe(truncated.length);
  });
});
