import type { AppStateCookie, FCAApi } from "fca-unofficial";
import type { MessengerEvent, Platform } from "./domain.ts";

/**
 * Custom FCA login used to bootstrap the client instead of the
 * bundled fca-unofficial login. Receives the normalized appState
 * cookies and must resolve with a logged-in FCA-shaped api.
 */
export type FcaLoginFunction = (appState: AppStateCookie[]) => Promise<FCAApi>;

export interface ClientOptions {
  appStatePath?: string;
  appState?: any[] | string;
  sessionStorePath?: string;
  platform?: Platform;
  /**
   * Custom login function (for example a different fca-unofficial
   * build or fork). When set, it replaces the bundled login during
   * connect; the library still configures and manages the returned
   * api. Ignored when fcaApi is set.
   */
  loginFca?: FcaLoginFunction;
  /**
   * A ready, already logged-in FCA api instance to borrow instead of
   * logging in. While connected, the library manages the api's MQTT
   * listener and stops it on disconnect; the session itself stays
   * owned by the caller. Takes precedence over loginFca and makes
   * appState optional.
   */
  fcaApi?: FCAApi;
}

export interface SessionData {
  userId: string;
  appState: Array<{ key: string; value: string }>;
  platform: Platform;
  updatedAt: number;
}

export interface SessionRepository {
  read(path: string): Promise<SessionData | null>;
  write(path: string, session: SessionData): Promise<void>;
}

export type MessengerEventMap = {
  [E in MessengerEvent as E["type"]]: E["data"];
} & {
  event: MessengerEvent;
};
