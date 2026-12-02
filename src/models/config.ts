import type { FCAApi } from "fca-unofficial";
import type { FcaLoginFunction } from "./client.ts";
import type { Platform } from "./domain.ts";

export interface AppEnv {
  appStatePath?: string;
  appState?: any[] | string;
  sessionStorePath?: string;
  platform: Platform;
}

export interface AuthConfig {
  appStatePath?: string;
  appState?: any[] | string;
  platform: Platform;
  loginFca?: FcaLoginFunction;
  fcaApi?: FCAApi;
  listenFca?: boolean;
}
