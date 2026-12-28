import { Injectable, inject } from '@angular/core';

import { NUXEO_SSO_POST_LOGIN_PATH } from '@nuxeo/satori-platform/nuxeo-client';

/**
 * Session-storage key for the in-app address to open after the next sign-in (NXSAT-932):
 * `{"path":"/view/…","user":"alice"}`. `user` is `null` for a link opened while signed out and the
 * signed-out user's name after a session expiry.
 *
 * Session storage, not local storage, so the address stays in the tab it was requested in and is
 * gone when that tab closes.
 */
export const POST_LOGIN_RETURN_STORAGE_KEY = 'nxs.postLoginReturn';

/** Where sign-in lands when neither a saved address nor `sso.postLoginPath` is usable. */
export const DEFAULT_POST_LOGIN_PATH = '/dashboard';

/** Longer than any route this application has; a longer value is not one it produced. */
const MAX_RETURN_PATH_LENGTH = 2048;

/** A reserved name (RFC 6761), so nothing the check resolves against can be a real host. */
const PROBE_ORIGIN = 'https://return-path.invalid';

/** How many rounds of percent-decoding a value is checked through. */
const MAX_DECODE_ROUNDS = 3;

/**
 * C0 controls, space and DEL — what URL parsers strip or skip before reading an authority.
 * Compared by code unit rather than with a regular expression, which `no-control-regex` forbids.
 */
function isControlOrSpace(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x20 || code === 0x7f;
}

function hasControlOrSpace(value: string): boolean {
  return Array.from(value).some(isControlOrSpace);
}

/** Whether the value begins with exactly one `/` and no authority-starting second character. */
function hasSafePrefix(value: string): boolean {
  // Stripped before the test so `/%09/evil.example` decoded (`/<TAB>/evil.example`) reads as the
  // `//evil.example` the parser would see.
  const compact = Array.from(value)
    .filter((char) => !isControlOrSpace(char))
    .join('');
  return compact.startsWith('/') && compact[1] !== '/' && compact[1] !== '\\';
}

/** `/login` and anything under it. Compared by segment, as these are router paths, not files. */
function isLoginRoute(pathname: string): boolean {
  return pathname.split('/')[1] === 'login';
}

/**
 * `value` when it is an address inside this application — a router URL such as
 * `/view/<uid>` or `/browse/…?preview=<uid>` — and `null` for anything else.
 *
 * **This is the boundary that stops a saved return address being an open redirect.** The value is
 * taken from the address bar, which whoever wrote the link controls, and is acted on after
 * sign-in, when a session exists. So the rule is an allow-list of one shape, a single-slash
 * absolute path, rather than a list of refused forms:
 *
 * - no scheme (`https:`, `javascript:`, `data:`) — the value must start with `/`;
 * - no authority — `//host`, `/\host`, and the same with a tab or newline between the two
 *   characters, which the URL parser drops;
 * - no backslash anywhere, and no raw control character or space;
 * - the same prefix rules after each of up to three rounds of percent-decoding, so `/%2F%2Fhost`
 *   and `/%5Chost` are refused too, and a value that does not decode is refused;
 * - resolved against a reserved probe origin, it must still be on that origin — the parser's own
 *   verdict, for any form the list above did not think of;
 * - not the sign-in page itself, which would loop.
 */
export function toSafeInAppPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_RETURN_PATH_LENGTH) {
    return null;
  }
  if (hasControlOrSpace(value) || value.includes('\\') || !hasSafePrefix(value)) return null;

  let current = value;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (decoded === current) break;
    if (!hasSafePrefix(decoded)) return null;
    current = decoded;
  }

  let url: URL;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN || isLoginRoute(url.pathname)) return null;
  return value;
}

interface StoredReturn {
  readonly path: string;
  readonly user: string | null;
}

function readStored(raw: string | null): StoredReturn | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { path, user } = parsed as Record<string, unknown>;
    if (typeof path !== 'string') return null;
    if (user !== null && typeof user !== 'string') return null;
    return { path, user };
  } catch {
    return null;
  }
}

/**
 * Remembers the address a user asked for before being sent to sign in, and hands it back once,
 * after sign-in, to the user it belongs to (NXSAT-932).
 */
@Injectable({ providedIn: 'root' })
export class PostLoginReturnService {
  private readonly postLoginPath = inject(NUXEO_SSO_POST_LOGIN_PATH);

  /**
   * Saves `path` for the next sign-in, replacing anything saved before. `user` restricts it to
   * that user: pass the signed-out user's name after a session expiry, `null` for a link opened
   * while signed out. An address that is not safe clears the slot instead of being kept.
   */
  remember(path: unknown, user: string | null): void {
    this.forget();
    const safe = toSafeInAppPath(path);
    if (safe === null) return;
    try {
      sessionStorage.setItem(
        POST_LOGIN_RETURN_STORAGE_KEY,
        JSON.stringify({ path: safe, user } satisfies StoredReturn),
      );
    } catch {
      // Storage can be blocked; sign-in then lands on the default page, as before.
    }
  }

  forget(): void {
    try {
      sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
    } catch {
      // Nothing was stored.
    }
  }

  /**
   * The saved address, if it belongs to `username`, and forgets it either way — it is used once.
   * Checked again on the way out, so a value written to storage by anything else is held to the
   * same rule as one this service wrote.
   */
  take(username: string | null): string | null {
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY);
    } catch {
      return null;
    }
    this.forget();
    const stored = readStored(raw);
    if (stored === null || username === null) return null;
    if (stored.user !== null && stored.user !== username) return null;
    return toSafeInAppPath(stored.path);
  }

  /** `sso.postLoginPath` as a router URL, or {@link DEFAULT_POST_LOGIN_PATH} when it is not one. */
  defaultPath(): string {
    const configured = this.postLoginPath.trim();
    // Refused before the slash is added, as `resolveSsoReturnUrl` does: `/https://evil.example/`
    // is a path, but not the one anybody meant.
    if (/^[a-z][a-z0-9+.-]*:/i.test(configured)) return DEFAULT_POST_LOGIN_PATH;
    const withSlash = configured.startsWith('/') ? configured : `/${configured}`;
    return toSafeInAppPath(withSlash) ?? DEFAULT_POST_LOGIN_PATH;
  }

  /** Where `username` goes after signing in: the saved address, else the default page. */
  destination(username: string | null): string {
    return this.take(username) ?? this.defaultPath();
  }
}
