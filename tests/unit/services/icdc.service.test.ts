import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { ICDCService } from "../../../src/services/icdc.service.ts";
import { DeviceStore } from "../../../src/e2ee/store/device-store.ts";

function httpOk(jsonBody: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => jsonBody,
    text: async () => JSON.stringify(jsonBody),
  } as unknown as Response;
}

function httpError(status: number, body: string) {
  return {
    ok: false,
    status,
    json: async () => {
      throw new Error("no json body");
    },
    text: async () => body,
  } as unknown as Response;
}

describe("ICDCService.register", () => {
  let store: DeviceStore;
  let testPath: string;
  let fetchMock: ReturnType<typeof jest.fn>;
  let service: ICDCService;

  beforeEach(async () => {
    testPath = path.join(os.tmpdir(), `icdc-device-${Math.random().toString(36).slice(2)}.json`);
    store = await DeviceStore.fromFile(testPath);
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    service = new ICDCService("test-agent");
  });

  afterEach(() => {
    if (fs.existsSync(testPath)) {
      fs.unlinkSync(testPath);
    }
  });

  it("proceeds to fb_register_v2 when fb_icdc_fetch returns 404 (no record yet)", async () => {
    fetchMock
      .mockResolvedValueOnce(httpError(404, "404 Not Found"))
      .mockResolvedValueOnce(httpOk({ status: 200, wa_device_id: 4242 }));

    await expect(service.register("fbid-1", "cat", "app-1", store)).resolves.toBe(4242);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [fetchUrl] = fetchMock.mock.calls[0] as unknown as [string];
    const [registerUrl, registerInit] = fetchMock.mock.calls[1] as unknown as [string, { body: string }];
    expect(fetchUrl).toContain("fb_icdc_fetch");
    expect(registerUrl).toContain("fb_register_v2");
    // Empty record: own identity becomes the only entry, seq goes 0 -> 1
    expect(String(registerInit.body)).toContain("icdc_seq=1");
  });

  it("still throws when fb_icdc_fetch returns 500", async () => {
    fetchMock.mockResolvedValueOnce(httpError(500, "server boom"));

    await expect(service.register("fbid-1", "cat", "app-1", store)).rejects.toThrow(
      "HTTP error 500: server boom",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps existing behavior when fetch returns 200 with a record", async () => {
    const otherIdentity = Buffer.alloc(33, 7).toString("base64");
    fetchMock
      .mockResolvedValueOnce(
        httpOk({ device_identities: [otherIdentity], icdc_seq: 5, status: 200 }),
      )
      .mockResolvedValueOnce(httpOk({ status: 200, wa_device_id: 777 }));

    await expect(service.register("fbid-1", "cat", "app-1", store)).resolves.toBe(777);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, registerInit] = fetchMock.mock.calls[1] as unknown as [string, { body: string }];
    // Existing record at seq 5, own identity appended: next seq is 6
    expect(String(registerInit.body)).toContain("icdc_seq=6");
  });

  it("still throws when fb_register_v2 itself fails", async () => {
    fetchMock
      .mockResolvedValueOnce(httpError(404, "404 Not Found"))
      .mockResolvedValueOnce(httpError(500, "register boom"));

    await expect(service.register("fbid-1", "cat", "app-1", store)).rejects.toThrow(
      "HTTP error 500: register boom",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
