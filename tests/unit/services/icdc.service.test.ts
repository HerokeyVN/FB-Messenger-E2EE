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

  it("registers with a single fb_register_v2 call and no identity-list fetch", async () => {
    fetchMock.mockResolvedValueOnce(httpOk({ status: 200, wa_device_id: 4242 }));

    await expect(service.register("fbid-1", "cat", "app-1", store)).resolves.toBe(4242);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [registerUrl, registerInit] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(registerUrl).toContain("fb_register_v2");
    const body = String(registerInit.body);
    expect(body).toContain("e_ident=");
    expect(body).toContain("e_regid=");
    expect(body).toContain("e_skey_val=");
    expect(body).not.toContain("icdc_list");
    expect(body).not.toContain("icdc_seq");
    expect(body).not.toContain("ihash");
  });

  it("throws when fb_register_v2 returns a non-200 inner status", async () => {
    fetchMock.mockResolvedValueOnce(httpOk({ status: 403, wa_device_id: 0 }));

    await expect(service.register("fbid-1", "cat", "app-1", store)).rejects.toThrow(
      "ICDC register failed with status 403",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws HttpStatusError when the register HTTP call itself fails", async () => {
    fetchMock.mockResolvedValueOnce(httpError(500, "register boom"));

    await expect(service.register("fbid-1", "cat", "app-1", store)).rejects.toThrow(
      "HTTP error 500: register boom",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
