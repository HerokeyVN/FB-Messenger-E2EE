import { decodePng, isPng } from "../../../src/e2ee/media/png-decode.ts";
import { encodeJpeg } from "../../../src/e2ee/media/jpeg-encode.ts";
import { transcodePngToJpeg } from "../../../src/e2ee/media/png-to-jpeg.ts";

/** Fixture PNGs generated with a reference imaging library; the expected
 * pixels below are that library's own decode of the same files. */
const FIXTURES: Record<string, { png: string; width: number; height: number; spots: Array<[number, number, number[]]> }> = {
  "rgb8.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAIklEQVR4nGNkYGDgYmCnHLEwCLAzMFABjRo0atCoQSPVIAB3KQyNTZ30eQAAAABJRU5ErkJggg==",
    width: 24, height: 16,
    spots: [
      [0, 0, [0, 0, 0, 255]],
      [23, 0, [230, 0, 161, 255]],
      [0, 15, [0, 240, 105, 255]],
      [23, 15, [230, 240, 10, 255]],
      [12, 8, [120, 128, 140, 255]],
      [1, 1, [10, 16, 14, 255]],
    ],
  },
  "rgba8.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABQAAAAMCAYAAABiDJ37AAAAJklEQVR4nGM8YSPHwMDAwAvFfGg0NjG8ckwMVAajBo4aOGogMQAAGY4COWbuGNMAAAAASUVORK5CYII=",
    width: 20, height: 12,
    spots: [
      [0, 0, [200, 60, 30, 0]],
      [19, 0, [200, 60, 30, 255]],
      [0, 11, [200, 60, 30, 0]],
      [19, 11, [200, 60, 30, 255]],
      [10, 6, [200, 60, 30, 134]],
      [1, 1, [200, 60, 30, 13]],
    ],
  },
  "gray8.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABIAAAAKCAAAAACcIFF9AAAAE0lEQVR4nGNk4EMHTJwYYLAKAQCWkwa0LGgyEAAAAABJRU5ErkJggg==",
    width: 18, height: 10,
    spots: [
      [0, 0, [0, 0, 0, 255]],
      [17, 0, [238, 238, 238, 255]],
      [0, 9, [81, 81, 81, 255]],
      [17, 9, [63, 63, 63, 255]],
      [9, 5, [171, 171, 171, 255]],
      [1, 1, [23, 23, 23, 255]],
    ],
  },
  "la8.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAAA4AAAAJCAQAAACoRNXiAAAAFUlEQVR4nGNk+C/0ARdkYsADhpEkAJe+DiuM3yfBAAAAAElFTkSuQmCC",
    width: 14, height: 9,
    spots: [
      [0, 0, [0, 0, 0, 255]],
      [13, 0, [234, 234, 234, 47]],
      [0, 8, [0, 0, 0, 255]],
      [13, 8, [234, 234, 234, 47]],
      [7, 4, [126, 126, 126, 143]],
      [1, 1, [18, 18, 18, 239]],
    ],
  },
  "pal8.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAMAAAAoLQ9TAAADAFBMVEUA/wAB/gMC/QYD/AkE+wwF+g8G+RIH+BUI9xgJ9hsK9R4L9CEM8yQN8icO8SoP8C0Q7zAR7jMS7TYT7DkU6zwV6j8W6UIX6EUY50gZ5ksa5U4b5FEc41Qd4lce4Vof4F0g32Ah3mMi3WYj3Gkk22wl2m8m2XIn2HUo13gp1nsq1X4r1IEs04Qt0ocu0Yov0I0wz5AxzpMyzZYzzJk0y5w1yp82yaI3yKU4x6g5xqs6xa47xLE8w7Q9wrc+wbo/wL1Av8BBvsNCvcZDvMlEu8xFus9GudJHuNVIt9hJtttKtd5LtOFMs+RNsudOsepPsO1Qr/BRrvNSrfZTrPlUq/xVqv9WqQJXqAVYpwhZpgtapQ5bpBFcoxRdohdeoRpfoB1gnyBhniNinSZjnClkmyxlmi9mmTJnmDVolzhpljtqlT5rlEFsk0RtkkdukUpvkE1wj1BxjlNyjVZzjFl0i1x1il92iWJ3iGV4h2h5hmt6hW57hHF8g3R9gnd+gXp/gH2Af4CBfoOCfYaDfImEe4yFeo+GeZKHeJWId5iJdpuKdZ6LdKGMc6SNcqeOcaqPcK2Qb7CRbrOSbbaTbLmUa7yVar+WacKXaMWYZ8iZZsuaZc6bZNGcY9SdYteeYdqfYN2gX+ChXuOiXeajXOmkW+ylWu+mWfKnWPWoV/ipVvuqVf6rVAGsUwStUgeuUQqvUA2wTxCxThOyTRazTBm0Sxy1Sh+2SSK3SCW4Ryi5Riu6RS67RDG8QzS9Qje+QTq/QD3AP0DBPkPCPUbDPEnEO0zFOk/GOVLHOFXIN1jJNlvKNV7LNGHMM2TNMmfOMWrPMG3QL3DRLnPSLXbTLHnUK3zVKn/WKYLXKIXYJ4jZJovaJY7bJJHcI5TdIpfeIZrfIJ3gH6DhHqPiHabjHKnkG6zlGq/mGbLnGLXoF7jpFrvqFb7rFMHsE8TtEsfuEcrvEM3wD9DxDtPyDdbzDNn0C9z1Ct/2CeL3COX4B+j5Buv6Be77BPH8A/T9Avf+Afr/AP1KcKcSAAABG0lEQVR4nAEQAe/+AAABAgMEBQYHCAkKCwwNDg8AEBESExQVFhcYGRobHB0eHwAgISIjJCUmJygpKissLS4vADAxMjM0NTY3ODk6Ozw9Pj8AQEFCQ0RFRkdISUpLTE1OTwBQUVJTVFVWV1hZWltcXV5fAGBhYmNkZWZnaGlqa2xtbm8AcHFyc3R1dnd4eXp7fH1+fwCAgYKDhIWGh4iJiouMjY6PAJCRkpOUlZaXmJmam5ydnp8AoKGio6SlpqeoqaqrrK2urwCwsbKztLW2t7i5uru8vb6/AMDBwsPExcbHyMnKy8zNzs8A0NHS09TV1tfY2drb3N3e3wDg4eLj5OXm5+jp6uvs7e7vAPDx8vP09fb3+Pn6+/z9/v8Wc3+BRyMQBAAAAABJRU5ErkJggg==",
    width: 16, height: 16,
    spots: [
      [0, 0, [0, 255, 0, 255]],
      [15, 0, [15, 240, 45, 255]],
      [0, 15, [240, 15, 208, 255]],
      [15, 15, [255, 0, 253, 255]],
      [8, 8, [136, 119, 152, 255]],
      [1, 1, [17, 238, 51, 255]],
    ],
  },
  "pal8_trns.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAMAAAAoLQ9TAAADAFBMVEUA/wAB/gMC/QYD/AkE+wwF+g8G+RIH+BUI9xgJ9hsK9R4L9CEM8yQN8icO8SoP8C0Q7zAR7jMS7TYT7DkU6zwV6j8W6UIX6EUY50gZ5ksa5U4b5FEc41Qd4lce4Vof4F0g32Ah3mMi3WYj3Gkk22wl2m8m2XIn2HUo13gp1nsq1X4r1IEs04Qt0ocu0Yov0I0wz5AxzpMyzZYzzJk0y5w1yp82yaI3yKU4x6g5xqs6xa47xLE8w7Q9wrc+wbo/wL1Av8BBvsNCvcZDvMlEu8xFus9GudJHuNVIt9hJtttKtd5LtOFMs+RNsudOsepPsO1Qr/BRrvNSrfZTrPlUq/xVqv9WqQJXqAVYpwhZpgtapQ5bpBFcoxRdohdeoRpfoB1gnyBhniNinSZjnClkmyxlmi9mmTJnmDVolzhpljtqlT5rlEFsk0RtkkdukUpvkE1wj1BxjlNyjVZzjFl0i1x1il92iWJ3iGV4h2h5hmt6hW57hHF8g3R9gnd+gXp/gH2Af4CBfoOCfYaDfImEe4yFeo+GeZKHeJWId5iJdpuKdZ6LdKGMc6SNcqeOcaqPcK2Qb7CRbrOSbbaTbLmUa7yVar+WacKXaMWYZ8iZZsuaZc6bZNGcY9SdYteeYdqfYN2gX+ChXuOiXeajXOmkW+ylWu+mWfKnWPWoV/ipVvuqVf6rVAGsUwStUgeuUQqvUA2wTxCxThOyTRazTBm0Sxy1Sh+2SSK3SCW4Ryi5Riu6RS67RDG8QzS9Qje+QTq/QD3AP0DBPkPCPUbDPEnEO0zFOk/GOVLHOFXIN1jJNlvKNV7LNGHMM2TNMmfOMWrPMG3QL3DRLnPSLXbTLHnUK3zVKn/WKYLXKIXYJ4jZJovaJY7bJJHcI5TdIpfeIZrfIJ3gH6DhHqPiHabjHKnkG6zlGq/mGbLnGLXoF7jpFrvqFb7rFMHsE8TtEsfuEcrvEM3wD9DxDtPyDdbzDNn0C9z1Ct/2CeL3COX4B+j5Buv6Be77BPH8A/T9Avf+Afr/AP1KcKcSAAABAHRSTlOAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA3IB8ewAAARtJREFUeJwBEAHv/gAAAQIDBAUGBwgJCgsMDQ4PABAREhMUFRYXGBkaGxwdHh8AICEiIyQlJicoKSorLC0uLwAwMTIzNDU2Nzg5Ojs8PT4/AEBBQkNERUZHSElKS0xNTk8AUFFSU1RVVldYWVpbXF1eXwBgYWJjZGVmZ2hpamtsbW5vAHBxcnN0dXZ3eHl6e3x9fn8AgIGCg4SFhoeIiYqLjI2OjwCQkZKTlJWWl5iZmpucnZ6fAKChoqOkpaanqKmqq6ytrq8AsLGys7S1tre4ubq7vL2+vwDAwcLDxMXGx8jJysvMzc7PANDR0tPU1dbX2Nna29zd3t8A4OHi4+Tl5ufo6err7O3u7wDw8fLz9PX29/j5+vv8/f7/FnN/gUcjEAQAAAAASUVORK5CYII=",
    width: 16, height: 16,
    spots: [
      [0, 0, [0, 255, 0, 128]],
      [15, 0, [15, 240, 45, 128]],
      [0, 15, [240, 15, 208, 128]],
      [15, 15, [255, 0, 253, 128]],
      [8, 8, [136, 119, 152, 128]],
      [1, 1, [17, 238, 51, 128]],
    ],
  },
  "interlaced.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAABYAAAAOCAYAAAArMezNAAAAJElEQVR4nGNkYEg+wc3AwEBtzMIgyEATMGrwqMGjBo8aTAwAAIfNAyVIWm4GAAAAAElFTkSuQmCC",
    width: 22, height: 14,
    spots: [
      [0, 0, [0, 0, 99, 200]],
      [21, 0, [231, 0, 99, 200]],
      [0, 13, [0, 221, 99, 200]],
      [21, 13, [231, 221, 99, 200]],
      [11, 7, [121, 119, 99, 200]],
      [1, 1, [11, 17, 99, 200]],
    ],
  },
  "gray16.png": {
    png: "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAFEAAAAAANai7KAAAAI0lEQVR4nGNkYHBgc2BzYHNgh9AsDEYMbAxsDGwM7BCaDAEAymUDccaUe5YAAAAASUVORK5CYII=",
    width: 8, height: 5,
    spots: [
      [0, 0, [0, 0, 0, 255]],
      [7, 0, [192, 192, 192, 255]],
      [0, 4, [0, 0, 0, 255]],
      [7, 4, [192, 192, 192, 255]],
      [4, 2, [0, 0, 0, 255]],
      [1, 1, [64, 64, 64, 255]],
    ],
  },
};

describe("decodePng", () => {
  it("decodes every fixture pixel-exact at the spot checks", () => {
    for (const [name, fx] of Object.entries(FIXTURES)) {
      const data = Buffer.from(fx.png, "base64");
      expect(isPng(data)).toBe(true);
      const decoded = decodePng(data);
      expect(decoded.width).toBe(fx.width);
      expect(decoded.height).toBe(fx.height);
      for (const [x, y, expected] of fx.spots) {
        const i = (y * fx.width + x) * 4;
        expect([decoded.rgba[i], decoded.rgba[i + 1], decoded.rgba[i + 2], decoded.rgba[i + 3]]).toEqual(expected);
      }
      void name;
    }
  });

  it("rejects non-PNG input", () => {
    expect(isPng(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false);
    expect(() => decodePng(Buffer.from("not a png"))).toThrow();
  });
});

describe("transcodePngToJpeg", () => {
  it("produces a structurally valid baseline JPEG with matching dimensions", () => {
    for (const fx of Object.values(FIXTURES)) {
      const jpg = transcodePngToJpeg(Buffer.from(fx.png, "base64"));
      expect(jpg).toBeDefined();
      const buf = jpg as Buffer;
      expect(buf[0]).toBe(0xff);
      expect(buf[1]).toBe(0xd8);
      expect(buf[buf.length - 2]).toBe(0xff);
      expect(buf[buf.length - 1]).toBe(0xd9);
      // Walk markers to SOF0 and read the frame dimensions.
      let off = 2;
      let sof: number[] | undefined;
      while (off < buf.length - 1) {
        if (buf[off] !== 0xff) break;
        const marker = buf[off + 1];
        if (marker === 0xc0) {
          sof = [buf.readUInt16BE(off + 5), buf.readUInt16BE(off + 7)];
          break;
        }
        if (marker === 0xda) break;
        off += 2 + buf.readUInt16BE(off + 2);
      }
      expect(sof).toEqual([fx.height, fx.width]);
    }
  });

  it("returns undefined for non-PNG input", () => {
    expect(transcodePngToJpeg(Buffer.from([0xff, 0xd8, 1, 2]))).toBeUndefined();
  });
});

describe("encodeJpeg", () => {
  it("encodes a solid color frame", () => {
    const rgb = Buffer.alloc(16 * 16 * 3);
    for (let i = 0; i < 16 * 16; i++) {
      rgb[i * 3] = 200; rgb[i * 3 + 1] = 30; rgb[i * 3 + 2] = 60;
    }
    const jpg = encodeJpeg(rgb, 16, 16, 90);
    expect(jpg[0]).toBe(0xff);
    expect(jpg[1]).toBe(0xd8);
    expect(jpg.length).toBeGreaterThan(200);
  });
});
