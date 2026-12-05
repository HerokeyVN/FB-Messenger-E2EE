import type { DeviceStore } from "../e2ee/store/device-store.ts";
import { logger } from "../utils/logger.ts";

export interface ICDCRegisterResponse {
  icdc_success?: boolean;
  product?: string;
  status: number;
  type?: string;
  wa_device_id: number;
}

export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    body: string,
  ) {
    super(`HTTP error ${status}: ${body}`);
    this.name = "HttpStatusError";
  }
}

export class ICDCService {
  private readonly baseUrl = "https://reg-e2ee.facebook.com/v2";
  private readonly origin = "https://www.messenger.com";
  private readonly referer = "https://www.messenger.com/messages/";
  private cookies: string = "";

  constructor(
    private readonly userAgent: string,
    initialCookies?: string,
  ) {
    if (initialCookies) this.cookies = initialCookies;
  }

  public setCookies(cookies: string): void {
    this.cookies = cookies;
  }

  public async register(
    fbid: string,
    fbCat: string,
    appId: string,
    deviceStore: DeviceStore,
  ): Promise<number> {
    logger.debug("ICDCService", "Starting ICDC registration...");

    // The register endpoint accepts the device key material on its own:
    // no identity-list fetch and no signed identity list are required.
    const form = new URLSearchParams();
    form.set("fbid", fbid);
    form.set("fb_cat", fbCat);
    form.set("app_id", appId);
    form.set("device_id", deviceStore.facebookUUID);

    // Registration ID: big-endian uint32
    const regIdBuf = Buffer.alloc(4);
    regIdBuf.writeUInt32BE(deviceStore.registrationId);
    form.set("e_regid", regIdBuf.toString("base64"));

    form.set("e_keytype", Buffer.from([0x05]).toString("base64")); // DJB_TYPE
    form.set("e_ident", deviceStore.getIdentityPublicKey().toString("base64"));

    // Signed Prekey ID: big-endian uint24 (last 3 bytes of uint32)
    const skeyIdBuf = Buffer.alloc(4);
    skeyIdBuf.writeUInt32BE(deviceStore.signedPreKeyId);
    form.set("e_skey_id", skeyIdBuf.subarray(1).toString("base64"));

    form.set("e_skey_val", deviceStore.getSignedPreKeyPublicKey().toString("base64"));
    form.set("e_skey_sig", deviceStore.signedPreKeySig.toString("base64"));

    const registerResp = await this.post<ICDCRegisterResponse>(
      "fb_register_v2",
      form
    );

    if (registerResp.status !== 200) {
      throw new Error(`ICDC register failed with status ${registerResp.status}`);
    }

    logger.info("ICDCService", `ICDC registration successful. WA Device ID: ${registerResp.wa_device_id}`);
    return registerResp.wa_device_id;
  }

  private async post<T>(endpoint: string, body: URLSearchParams): Promise<T> {
    const url = `${this.baseUrl}/${endpoint}`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": this.userAgent,
        "Origin": this.origin,
        "Referer": this.referer,
        "Cookie": this.cookies,
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "cross-site",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new HttpStatusError(response.status, text);
    }

    return response.json() as Promise<T>;
  }
}
