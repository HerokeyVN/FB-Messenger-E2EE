import { decodePng, isPng } from "./png-decode.ts";
import { encodeJpeg } from "./jpeg-encode.ts";

/**
 * Transcode PNG image bytes to a baseline JPEG, the same normalization
 * native clients apply before upload (receiving clients only render JPEG
 * image blobs; the message keeps the original PNG metadata). Alpha is
 * composited over white. Returns undefined when the input is not a PNG
 * or cannot be decoded, so callers can fall back to the original bytes.
 */
export function transcodePngToJpeg(data: Buffer, quality = 88): Buffer | undefined {
  if (!isPng(data)) return undefined;
  try {
    const { width, height, rgba } = decodePng(data);
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const a = rgba[i * 4 + 3] ?? 255;
      const inv = 255 - a;
      rgb[i * 3] = Math.round(((rgba[i * 4] ?? 0) * a + 255 * inv) / 255);
      rgb[i * 3 + 1] = Math.round(((rgba[i * 4 + 1] ?? 0) * a + 255 * inv) / 255);
      rgb[i * 3 + 2] = Math.round(((rgba[i * 4 + 2] ?? 0) * a + 255 * inv) / 255);
    }
    return encodeJpeg(rgb, width, height, quality);
  } catch {
    return undefined;
  }
}
