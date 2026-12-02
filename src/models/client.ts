import type { AppStateCookie, FCAApi } from "fca-unofficial";
import type { MessengerEvent, Platform } from "./domain.ts";

/**
 * FCA login supplied by the caller (the library bundles no FCA
 * implementation). Receives the normalized appState cookies and
 * must resolve with a logged-in FCA-shaped api.
 */
export type FcaLoginFunction = (appState: AppStateCookie[]) => Promise<FCAApi>;

export interface ClientOptions {
  appStatePath?: string;
  appState?: any[] | string;
  sessionStorePath?: string;
  platform?: Platform;
  /**
   * Login function from your own FCA implementation (for example
   * @vangbanlanhat/fca-unofficial). Required unless fcaApi is set:
   * connect() throws without one of the two. The library configures
   * and manages the returned api. Ignored when fcaApi is set.
   */
  loginFca?: FcaLoginFunction;
  /**
   * A ready, already logged-in FCA api instance to borrow instead of
   * logging in. One of loginFca or fcaApi is required. While
   * connected, the library manages the api's MQTT listener and stops
   * it on disconnect; the session itself stays owned by the caller.
   * Takes precedence over loginFca and makes appState optional.
   */
  fcaApi?: FCAApi;
  /**
   * Whether connect() starts the FCA MQTT listener that forwards
   * plaintext (non-E2EE) events. Defaults to true. Set to false when
   * the embedding app runs its own FCA listener for the same account:
   * two iris sync queues for one account starve each other, and the
   * library does not need this listener for E2EE traffic, which runs
   * over its own socket.
   */
  listenFca?: boolean;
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
