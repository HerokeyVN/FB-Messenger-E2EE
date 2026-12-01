import { readFile, rename, writeFile } from "node:fs/promises";

import type { AppStateCookie } from "fca-unofficial";

import type { AuthConfig } from "../models/config.ts";
import type { SessionData, SessionRepository } from "../models/client.ts";

function normalizeAppStateCookie(item: unknown): AppStateCookie {
  const cookie = (item ?? {}) as Record<string, unknown>;
  return {
    key: String(cookie.key ?? cookie.name ?? ""),
    value: String(cookie.value ?? ""),
    domain: typeof cookie.domain === "string" ? cookie.domain : ".facebook.com",
    path: typeof cookie.path === "string" ? cookie.path : "/",
    expires:
      typeof cookie.expires === "number" && Number.isFinite(cookie.expires)
        ? cookie.expires
        : typeof cookie.expirationDate === "number" && Number.isFinite(cookie.expirationDate)
          ? cookie.expirationDate
          : Date.now() + 1000 * 60 * 60 * 24 * 365,
  };
}

// Change detection ignores `expires`: cookies without a numeric expiry
// get a synthetic fallback that changes on every normalization, which
// would otherwise look like a rotation. A pure expiry extension rides
// along with the next value rotation.
function appStateChangeKey(cookies: readonly AppStateCookie[]): string {
  return JSON.stringify(cookies.map(cookie => [cookie.key, cookie.value, cookie.domain, cookie.path]));
}

export class AuthService {
  private readonly persistedAppStateJson = new Map<string, string>();

  public constructor(private readonly sessionRepository: SessionRepository) {}

  public async readAppState(config: AuthConfig): Promise<AppStateCookie[]> {
    let parsed: unknown;

    if (config.appState) {
      if (typeof config.appState === "string") {
        parsed = JSON.parse(config.appState);
      } else {
        parsed = config.appState;
      }
    } else if (config.appStatePath) {
      const raw = await readFile(config.appStatePath, "utf-8");
      parsed = JSON.parse(raw);
    } else {
      throw new Error("Either appState or appStatePath must be provided");
    }

    if (!Array.isArray(parsed)) {
      throw new Error("Invalid appState format: expected an array");
    }

    return parsed.map(normalizeAppStateCookie);
  }

  /** Remember the on-disk appState so only real rotations get written back. */
  public seedPersistedAppState(path: string, cookies: readonly AppStateCookie[]): void {
    this.persistedAppStateJson.set(path, appStateChangeKey(cookies.map(normalizeAppStateCookie)));
  }

  /**
   * Write rotated session cookies back to the appState file. Facebook
   * rotates session cookies in its responses; without this write-back
   * the file stays a stale snapshot that is eventually rejected.
   * Writes are atomic (temp file + rename), skipped when nothing
   * changed, and refused for empty or c_user-less cookie sets so a
   * broken read can never clobber a good file. Returns true when the
   * file was actually updated.
   */
  public async persistAppState(path: string, cookies: readonly unknown[]): Promise<boolean> {
    const normalized = cookies.map(normalizeAppStateCookie).filter(cookie => cookie.key.length > 0);
    if (normalized.length === 0) return false;
    if (!normalized.some(cookie => cookie.key === "c_user")) return false;

    const changeKey = appStateChangeKey(normalized);
    if (this.persistedAppStateJson.get(path) === changeKey) return false;

    const tmpPath = `${path}.tmp`;
    await writeFile(tmpPath, JSON.stringify(normalized, null, 2), "utf-8");
    await rename(tmpPath, path);
    this.persistedAppStateJson.set(path, changeKey);
    return true;
  }

  public async saveSession(path: string, session: SessionData): Promise<void> {
    await this.sessionRepository.write(path, session);
  }

  public async loadSession(path: string): Promise<SessionData | null> {
    return this.sessionRepository.read(path);
  }
}
