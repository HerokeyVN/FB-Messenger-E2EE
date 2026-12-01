import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { AuthService } from "../../../src/services/auth.service.ts";

const repoStub = {
  read: async () => null,
  write: async () => undefined,
} as any;

describe("AuthService.persistAppState", () => {
  let service: AuthService;
  let filePath: string;

  beforeEach(() => {
    service = new AuthService(repoStub);
    filePath = path.join(os.tmpdir(), `appstate-${Math.random().toString(36).slice(2)}.json`);
  });

  afterEach(() => {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    if (fs.existsSync(`${filePath}.tmp`)) fs.unlinkSync(`${filePath}.tmp`);
  });

  const baseCookies = [
    { key: "c_user", value: "1001", domain: ".facebook.com", path: "/" },
    { key: "xs", value: "secret-a", domain: ".facebook.com", path: "/" },
  ];

  it("writes the normalized cookie set atomically", async () => {
    const updated = await service.persistAppState(filePath, baseCookies);
    expect(updated).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ key: "c_user", value: "1001" });
    expect(fs.existsSync(`${filePath}.tmp`)).toBe(false);
  });

  it("skips the write when nothing changed", async () => {
    await service.persistAppState(filePath, baseCookies);
    const updated = await service.persistAppState(filePath, baseCookies);
    expect(updated).toBe(false);
  });

  it("writes again after a cookie rotates", async () => {
    await service.persistAppState(filePath, baseCookies);
    const rotated = [baseCookies[0], { ...baseCookies[1], value: "secret-b" }];
    const updated = await service.persistAppState(filePath, rotated as any);
    expect(updated).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(parsed[1].value).toBe("secret-b");
  });

  it("refuses empty or c_user-less cookie sets", async () => {
    await service.persistAppState(filePath, baseCookies);
    expect(await service.persistAppState(filePath, [])).toBe(false);
    expect(await service.persistAppState(filePath, [{ key: "xs", value: "x" }])).toBe(false);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(parsed[0].value).toBe("1001");
  });

  it("seeding with the on-disk state suppresses the first write", async () => {
    service.seedPersistedAppState(filePath, baseCookies as any);
    const updated = await service.persistAppState(filePath, baseCookies);
    expect(updated).toBe(false);
    expect(fs.existsSync(filePath)).toBe(false);
  });
});
