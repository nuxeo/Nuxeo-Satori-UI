import { Injectable, inject } from '@angular/core';
import { DefaultUrlSerializer, PRIMARY_OUTLET, type UrlSegmentGroup } from '@angular/router';

import { NUXEO_SSO_POST_LOGIN_PATH } from '@nuxeo/satori-platform/nuxeo-client';

import { SHARE_TOKEN_PARAM, readShareTokenFromBrowserUrl } from './share-token.util';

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

/**
 * A bound on the saved address, not a guess at the longest route. Browse encodes every folder name
 * and a non-Latin character takes nine characters (`%E5%B9%B4`), so a deep folder passes 2,048
 * easily and must still come back after sign-in (review of PR 888). 32 KiB leaves room for any
 * address a person opens while keeping session storage and the checks below bounded.
 */
const MAX_RETURN_PATH_LENGTH = 32_768;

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

/**
 * Decodes `%00`–`%7F` and leaves every other `%` as it stands, so it never throws.
 *
 * The rounds after the first cannot use `decodeURIComponent`: once `%25` has become a literal `%`,
 * a folder named `100%` no longer decodes and would be refused (review of PR 888). Stopping at
 * that failure instead would let a trailing `%25` hide `%2F%2F` from the check. Only ASCII matters
 * here — the characters that open an authority, `/` and `\`, are ASCII — so decoding just those
 * escapes checks the same prefixes without the failure.
 */
function decodeAsciiEscapes(value: string): string {
  return value.replace(/%([0-7][0-9a-f])/gi, (_escape, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

const ROUTER_URLS = new DefaultUrlSerializer();

/**
 * Whether the router can open `value` as a page of this application other than the sign-in page,
 * judged by the router's own parser rather than by reading the string:
 *
 * - it must parse — `router.parseUrl` throws on `/;a=b/login`, which would break the guard that
 *   hands the address back;
 * - it may open only the primary outlet, at any depth, as the application has no named ones
 *   (`/(aux:x)`, `/browse/(a/(b//aux:x))`);
 * - its first segment must not be `login`, in any form the router reads as that: matrix
 *   parameters (`/login;x=1`), escapes (`/%6Cogin`) or outlet syntax (`/(login)`,
 *   `/(primary:login)`, `/login(aux:x)`). As `sso.postLoginPath` — read on every sign-in, not
 *   once — such a value would send a signed-in user back to the sign-in page for ever (review of
 *   PR 888).
 */
function isNavigableAppPage(value: string): boolean {
  let group: UrlSegmentGroup;
  try {
    group = ROUTER_URLS.parse(value).root;
  } catch {
    return false;
  }
  // A named outlet anywhere in the tree, not only on the way to the first segment
  // (`/browse/(a/(b//aux:x))`; review of PR 888).
  if (opensNamedOutlet(group)) return false;
  // The root holds only outlets; walk the primary one down to its first segment.
  for (;;) {
    if (group.segments.length > 0) return group.segments[0].path !== 'login';
    const primary = group.children[PRIMARY_OUTLET];
    if (!primary) return false;
    group = primary;
  }
}

function opensNamedOutlet(group: UrlSegmentGroup): boolean {
  return Object.entries(group.children).some(
    ([outlet, child]) => outlet !== PRIMARY_OUTLET || opensNamedOutlet(child),
  );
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
 * - the value must percent-decode, and the same prefix rules hold after each of up to three
 *   further rounds of decoding its ASCII escapes, so `/%2F%2Fhost`, `/%252F%252Fhost` and
 *   `/%5Chost` are refused while `/browse/…/100%25` (a folder named `100%`) is kept;
 * - resolved against a reserved probe origin, it must still be on that origin — the parser's own
 *   verdict, for any form the list above did not think of;
 * - the router must be able to open it, and not as the sign-in page, which would loop.
 */
export function toSafeInAppPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_RETURN_PATH_LENGTH) {
    return null;
  }
  if (hasControlOrSpace(value) || value.includes('\\') || !hasSafePrefix(value)) return null;

  // The value as given must decode, as the router decodes it once and a malformed escape fails
  // the navigation.
  try {
    decodeURIComponent(value);
  } catch {
    return null;
  }
  let current = value;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round++) {
    const decoded = decodeAsciiEscapes(current);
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
  if (url.origin !== PROBE_ORIGIN || !isNavigableAppPage(value)) return null;
  return value;
}

function isShareTokenParameter(part: string): boolean {
  const key = part.split('=', 1)[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(key) === SHARE_TOKEN_PARAM;
  } catch {
    // A key that does not decode is not one anything reads; dropping it costs nothing.
    return true;
  }
}

/**
 * `path` without its Instant Share `token` parameter, in the query or in a query inside the
 * fragment (third and fourth reviews of PR 888).
 *
 * A share link whose token exchange failed leaves the user signed out, and `authGuard` then saves
 * the URL the router is navigating to. Hydration has already stripped the token from the address
 * bar, but not from that URL, so without this the token would sit in session storage and be put
 * back in the address bar after sign-in. Every other parameter (`preview`, …) is kept byte for
 * byte rather than re-serialised, so nothing else about the address changes.
 */
export function withoutShareToken(path: string): string {
  const hashAt = path.indexOf('#');
  const beforeFragment = hashAt >= 0 ? path.slice(0, hashAt) : path;
  const fragment = hashAt >= 0 ? path.slice(hashAt + 1) : null;
  const kept = withoutShareTokenInQuery(beforeFragment);
  if (fragment === null) return kept;
  // A query inside the fragment — `/view/<uid>#?token=…` — is read as a share token by
  // `readShareTokenFromBrowserUrl` too, so it is stripped the same way (fourth review of PR 888).
  const cleanFragment = withoutShareTokenInQuery(fragment);
  return withoutShareTokenInReaderTail(cleanFragment === '' ? kept : `${kept}#${cleanFragment}`);
}

/**
 * `path` without a `token` entry anywhere in the list `readShareTokenFromBrowserUrl` parses: in the
 * hash router's address bar, everything after the first `?`, `#` included, split on `&` — so
 * `/view/<uid>?preview=<uid>#&token=…` carries one (fifth review of PR 888). A `#` left with
 * nothing after it is dropped.
 */
function withoutShareTokenInReaderTail(path: string): string {
  const queryAt = path.indexOf('?');
  if (queryAt < 0) return path;
  const kept = path
    .slice(queryAt + 1)
    .split('&')
    .filter((part) => !isShareTokenParameter(part))
    .join('&');
  let joined = `${path.slice(0, queryAt)}?${kept}`;
  // A loop, not `/[?&#]+$/`, which backtracks quadratically on a long run of those characters.
  while (joined.length > 1 && '?&#'.includes(joined[joined.length - 1])) {
    joined = joined.slice(0, -1);
  }
  return joined;
}

/**
 * Whether the app's own reader would find a share token in `path` once it is in the address bar.
 * The fail-closed backstop for {@link withoutShareToken}: an address it did not fully clean is not
 * saved or returned at all, whatever shape the token took. Proved by disabling the stripping on
 * purpose: every token case then falls back to the default page and none reaches storage.
 */
function carriesShareToken(path: string): boolean {
  if (readShareTokenFromBrowserUrl(`${PROBE_ORIGIN}/#${path}`) !== null) return true;
  // Stricter than the reader, which does not see `?a=1#?token=…`: any `token` entry between `?`,
  // `&` or `#` separators counts, so the secret is kept out of storage whether or not something
  // would read it back as a token.
  return path.split(/[?&#]/).slice(1).some(isShareTokenParameter);
}

/** `path` without its share token, or `null` if one would still be read from it. */
function cleanedOfShareToken(path: string): string | null {
  const cleaned = withoutShareToken(path);
  return carriesShareToken(cleaned) ? null : cleaned;
}

/** `value` (`base?query`) without `token` in its query; `base` and the other parameters unchanged. */
function withoutShareTokenInQuery(value: string): string {
  const queryAt = value.indexOf('?');
  if (queryAt < 0) return value;
  const kept = value
    .slice(queryAt + 1)
    .split('&')
    .filter((part) => part !== '' && !isShareTokenParameter(part));
  const query = kept.length > 0 ? `?${kept.join('&')}` : '';
  return `${value.slice(0, queryAt)}${query}`;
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
    const safe = toSafeInAppPath(typeof path === 'string' ? cleanedOfShareToken(path) : path);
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
    return toSafeInAppPath(cleanedOfShareToken(stored.path));
  }

  /** `sso.postLoginPath` as a router URL, or {@link DEFAULT_POST_LOGIN_PATH} when it is not one. */
  defaultPath(): string {
    // `sso.postLoginPath` is a browser path, the URL Nuxeo returns to after SSO. In a hash-routed
    // deployment that puts the route in the fragment — `/nuxeo/agentic-ui/#/tasks` — and the route
    // is what the router needs (second review of PR 888).
    const raw = this.postLoginPath.trim();
    const hash = raw.indexOf('#');
    const configured = hash >= 0 ? raw.slice(hash + 1) : raw;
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
