import { describe, expect, it } from 'vitest';

import {
  type AppBootstrapConfig,
  type AppBrandingConfig,
  type AppCommentsConfig,
  DEFAULT_APP_BOOTSTRAP_CONFIG,
  describeBrandingLogoRefusal,
  describeSsoEndpointPathForm,
  mergeBootstrapConfig,
  nuxeoOriginsOf,
  resolveBrandingLogoUrl,
  resolveTheme,
} from './bootstrap-config';

describe('branding.logo', () => {
  const logoOf = (logo: unknown) =>
    mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { branding: { logo } }).branding.logo;

  it('ships with no logo, so the Satori marks render', () => {
    expect(DEFAULT_APP_BOOTSTRAP_CONFIG.branding.logo).toBeNull();
  });

  it.each([
    ['a file beside bootstrap.json', 'acme-logo.svg'],
    ['a relative path below it', 'brand/acme.png'],
    ['an https URL', 'https://cdn.example.com/acme.svg'],
    ['a data:image URI', 'data:image/png;base64,iVBORw0KGgo='],
    ['an inline SVG data URI', 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['a file name with a query and a fragment', 'acme-logo.svg?v=2#mark'],
  ])('accepts %s', (_label, src) => {
    expect(logoOf({ src, alt: 'Acme' })).toEqual({ src, alt: 'Acme' });
  });

  it.each([
    ['an absolute Nuxeo REST path', '/nuxeo/api/v1/id/abc/@blob/file:content'],
    ['a protocol-relative URL', '//evil.example/logo.svg'],
    ['a parent-directory segment', '../agentic-ui/assets/logo.svg'],
    ['an encoded parent-directory segment', '%2e%2e/api/v1/me'],
    ['a mixed-case encoded parent segment', 'brand/.%2E/api/v1/me'],
    ['a backslash path', '..\\secret.svg'],
    ['an http URL', 'http://cdn.example.com/acme.svg'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a non-image data URI', 'data:text/html,<script>alert(1)</script>'],
    ['an unparseable https URL', 'https://exa mple.com/logo.svg'],
    ['a blank src', '   '],
    // These resolve to bootstrap.json itself.
    ['a query alone', '?v=1'],
    ['a fragment alone', '#logo'],
    // The URL parser deletes tabs and newlines and strips leading control characters, so each
    // of these resolves to something the string as written does not look like.
    ['a tab hidden in a parent segment', '.\t./api/v1/me'],
    ['a newline hidden in an http scheme', 'h\nttp://cdn.example/logo.svg'],
    ['a leading control character before an absolute path', '\u0001/nuxeo/api/v1/me'],
    ['an empty data:image URI', 'data:image/'],
    ['a data:image URI with no payload', 'data:image/png;base64,'],
    ['a data:image URI with no subtype', 'data:image/,iVBORw0KGgo='],
    ['a data:image URI whose payload is only a fragment', 'data:image/png,#logo'],
    ['a base64 data:image URI whose payload is only a fragment', 'data:image/png;base64,#logo'],
  ])('rejects %s and keeps the Satori marks', (_label, src) => {
    expect(logoOf({ src, alt: 'Acme' })).toBeNull();
  });

  it.each([
    ['absent', undefined],
    ['a string instead of an object', 'acme-logo.svg'],
    ['an object without src', { alt: 'Acme' }],
    ['a non-string src', { src: 42 }],
  ])('treats %s as not configured', (_label, logo) => {
    expect(logoOf(logo)).toBeNull();
  });

  it('trims src and alt, and defaults a missing or non-string alt to empty', () => {
    expect(logoOf({ src: '  acme.svg ', alt: ' Acme ' })).toEqual({ src: 'acme.svg', alt: 'Acme' });
    expect(logoOf({ src: 'acme.svg' })).toEqual({ src: 'acme.svg', alt: '' });
    expect(logoOf({ src: 'acme.svg', alt: 7 })).toEqual({ src: 'acme.svg', alt: '' });
  });

  it('keeps a logo an earlier layer set when this one omits or garbles it, and clears it on null', () => {
    const base = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      branding: { ...DEFAULT_APP_BOOTSTRAP_CONFIG.branding, logo: { src: 'a.svg', alt: 'A' } },
    };

    expect(
      mergeBootstrapConfig(base, { branding: { logo: { src: '/nuxeo/api' } } }).branding.logo,
    ).toEqual({ src: 'a.svg', alt: 'A' });
    expect(
      mergeBootstrapConfig(base, { branding: { applicationTitle: 'X' } }).branding.logo,
    ).toEqual({ src: 'a.svg', alt: 'A' });
    expect(mergeBootstrapConfig(base, { branding: { logo: null } }).branding.logo).toBeNull();
  });

  it('resolves a relative src against the configuration directory, not the bundle', () => {
    const configUrl = 'https://nuxeo.example/nuxeo/agentic-ui-config/bootstrap.json';

    expect(resolveBrandingLogoUrl('acme-logo.svg', configUrl)).toBe(
      'https://nuxeo.example/nuxeo/agentic-ui-config/acme-logo.svg',
    );
    expect(resolveBrandingLogoUrl('https://cdn.example.com/a.svg', configUrl)).toBe(
      'https://cdn.example.com/a.svg',
    );
  });
});

/**
 * NXSAT-313, plan item F1. The tab icon was the last branding surface that was not configurable,
 * so a demo branded for a prospect showed their name next to the Nuxeo mark.
 *
 * These assert the property the ticket turns on: `favicon` is read by the **same** function as
 * `logo`, so every rule the logo's `src` has — and there are four of them that cost a review
 * round each — applies to it without a second implementation to keep in step. The cases are
 * therefore deliberately a subset of the logo's above, picked to span the rule families rather
 * than to re-enumerate them; re-listing all 24 would be a second copy of the thing this ticket
 * exists not to have.
 */
describe('branding.favicon', () => {
  const faviconOf = (favicon: unknown) =>
    mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { branding: { favicon } }).branding.favicon;

  it('ships absent, so the packaged icon renders', () => {
    expect(DEFAULT_APP_BOOTSTRAP_CONFIG.branding.favicon).toBeNull();
  });

  /**
   * The key is **optional**, so a branding object written before it existed is still a valid one
   * — the half of the Copilot finding on PR 546 that was conceded. A required member added to an
   * exported interface breaks every caller that constructs one, which is what made the PR's
   * "minor" classification wrong until the key became optional.
   *
   * Asserted on a base with the key genuinely deleted rather than set to `null`, because `null`
   * is the case the suite above already covers and it is not the one that used to fail to
   * compile. The merge must leave the absence alone: normalising it to `null` would be a value
   * the caller's base never had, and would make the `?` on the type a decoration.
   */
  it('leaves an absent key absent rather than normalising it to null', () => {
    const branding: AppBrandingConfig = {
      applicationTitle: 'Acme',
      documentTitle: 'Acme',
      logo: null,
    };
    const base: AppBootstrapConfig = { ...DEFAULT_APP_BOOTSTRAP_CONFIG, branding };

    // Nothing configured, and nothing invented.
    expect(mergeBootstrapConfig(base, {}).branding.favicon).toBeUndefined();
    expect(
      mergeBootstrapConfig(base, { branding: { applicationTitle: 'X' } }).branding.favicon,
    ).toBeUndefined();
    // A key that is absent from the base is still *settable*, and still refused when unusable:
    // optional must not mean unvalidated.
    expect(
      mergeBootstrapConfig(base, { branding: { favicon: { src: 'a.png' } } }).branding.favicon,
    ).toEqual({ src: 'a.png', alt: '' });
    expect(
      mergeBootstrapConfig(base, { branding: { favicon: { src: '/nuxeo/api/v1/me' } } }).branding
        .favicon,
    ).toBeUndefined();
  });

  it.each([
    ['a contributed asset', 'assets/acme-icon.png'],
    ['an .ico beside bootstrap.json', 'acme.ico'],
    ['an https URL', 'https://cdn.example.com/acme.ico'],
    ['a data:image URI', 'data:image/png;base64,iVBORw0KGgo='],
  ])('accepts %s', (_label, src) => {
    expect(faviconOf({ src })).toEqual({ src, alt: '' });
  });

  it.each([
    ['an absolute Nuxeo REST path', '/nuxeo/api/v1/id/abc/@blob/file:content'],
    ['a protocol-relative URL', '//evil.example/icon.png'],
    ['a parent-directory segment', '../agentic-ui/assets/icon.png'],
    ['an encoded parent-directory segment', '%2e%2e/api/v1/me'],
    ['a backslash path', '..\\secret.ico'],
    ['an http URL', 'http://cdn.example.com/acme.ico'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a non-image data URI', 'data:text/html,<script>alert(1)</script>'],
    ['a tab hidden in a parent segment', '.\t./api/v1/me'],
    ['a blank src', '   '],
  ])('rejects %s and keeps the packaged icon', (_label, src) => {
    expect(faviconOf({ src })).toBeNull();
  });

  it('keeps a favicon an earlier layer set when this one omits or garbles it, and clears it on null', () => {
    const base = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      branding: { ...DEFAULT_APP_BOOTSTRAP_CONFIG.branding, favicon: { src: 'a.png', alt: '' } },
    };

    expect(
      mergeBootstrapConfig(base, { branding: { favicon: { src: '/nuxeo/api' } } }).branding.favicon,
    ).toEqual({ src: 'a.png', alt: '' });
    expect(
      mergeBootstrapConfig(base, { branding: { applicationTitle: 'X' } }).branding.favicon,
    ).toEqual({ src: 'a.png', alt: '' });
    expect(mergeBootstrapConfig(base, { branding: { favicon: null } }).branding.favicon).toBeNull();
  });

  it('is independent of the logo, so a deployment may set either alone', () => {
    const logoOnly = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      branding: { logo: { src: 'a.svg', alt: 'A' } },
    }).branding;
    const faviconOnly = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      branding: { favicon: { src: 'a.png' } },
    }).branding;

    expect(logoOnly.favicon).toBeNull();
    expect(faviconOnly.logo).toBeNull();
    expect(faviconOnly.favicon).toEqual({ src: 'a.png', alt: '' });
  });
});

describe('resolveBrandingLogoUrl — the check on the URL the browser loads', () => {
  const configUrl = 'https://app.example/nuxeo/agentic-ui-config/bootstrap.json';

  it('refuses a same-origin URL outside the configuration directory', () => {
    expect(
      resolveBrandingLogoUrl('https://app.example/nuxeo/api/v1/id/x/@blob/file:content', configUrl),
    ).toBeNull();
    expect(
      resolveBrandingLogoUrl(
        'https://app.example/nuxeo/agentic-ui-config/brand/acme.svg',
        configUrl,
      ),
    ).toBe('https://app.example/nuxeo/agentic-ui-config/brand/acme.svg');
  });

  it('refuses any URL on another origin that serves Nuxeo', () => {
    expect(
      resolveBrandingLogoUrl('https://api.example/static/acme.svg', configUrl, [
        'https://api.example',
      ]),
    ).toBeNull();
  });

  // The rule is about the host, so neither a different scheme nor a different port steps around
  // it. Not a cookie control for these cross-origin cases — see `resolveBrandingLogoUrl`.
  it('refuses another scheme or port on a host that serves Nuxeo', () => {
    expect(
      resolveBrandingLogoUrl('https://app.example:8443/nuxeo/api/v1/me', configUrl),
    ).toBeNull();
    expect(
      resolveBrandingLogoUrl('https://api.example/nuxeo/api/v1/me', configUrl, [
        'http://api.example',
      ]),
    ).toBeNull();
  });

  it('allows https on a third-party origin, and nothing else there', () => {
    expect(resolveBrandingLogoUrl('https://cdn.example/acme.svg', configUrl)).toBe(
      'https://cdn.example/acme.svg',
    );
    expect(resolveBrandingLogoUrl('http://cdn.example/acme.svg', configUrl)).toBeNull();
  });

  /**
   * NXSAT-724. The rule above is stated in terms of the host, but it compared the host as the URL
   * parser left it. The parser canonicalises case and every IPv4 form (`127.1` and `0x7f.0.0.1`
   * both become `127.0.0.1`), so those were never gaps — but it **keeps a trailing dot**, which is
   * the FQDN form of the very same host.
   */
  it.each([
    ['a trailing dot on the configuration host', 'https://app.example./nuxeo/api/v1/me'],
    ['a trailing dot with an explicit port', 'https://app.example.:8443/nuxeo/api/v1/me'],
    ['a trailing dot on the path of the configuration directory', 'https://app.example./x.svg'],
  ])('refuses %s', (_label, src) => {
    expect(resolveBrandingLogoUrl(src, configUrl)).toBeNull();
  });

  it('refuses a trailing dot on another configured Nuxeo origin', () => {
    expect(
      resolveBrandingLogoUrl('https://api.example./static/acme.svg', configUrl, [
        'https://api.example',
      ]),
    ).toBeNull();
  });

  /**
   * The documented side effect of normalising the host but matching the same-origin exception on
   * the origin as written: a trailing dot takes a path that really is inside the configuration
   * directory out of the exception, and the host rule then refuses it. Pinned here because the
   * extensibility contract states it, and a stated guarantee with no test is not a guarantee.
   */
  it('refuses the configuration directory itself when the host carries a trailing dot', () => {
    expect(
      resolveBrandingLogoUrl('https://app.example./nuxeo/agentic-ui-config/acme.svg', configUrl),
    ).toBeNull();
    // Written the way the application is served, the same path is accepted.
    expect(
      resolveBrandingLogoUrl('https://app.example/nuxeo/agentic-ui-config/acme.svg', configUrl),
    ).toBe('https://app.example/nuxeo/agentic-ui-config/acme.svg');
  });

  /**
   * NXSAT-724 cases B and C as reported, against a dev deployment on loopback. `localhost`,
   * `127.0.0.0/8` and `[::1]` all name this machine, so a logo at any of them reaches the same
   * server the configuration came from.
   */
  it.each([
    [
      'the host written exactly (the control, already refused)',
      'https://localhost:4200/nuxeo/icons/x.png',
    ],
    ['a trailing dot', 'https://localhost.:4200/nuxeo/icons/x.png'],
    ['the IPv4 loopback address', 'https://127.0.0.1:4200/nuxeo/icons/x.png'],
    ['a short IPv4 loopback form', 'https://127.1:4200/nuxeo/icons/x.png'],
    ['another address in 127.0.0.0/8', 'https://127.0.0.2:4200/nuxeo/icons/x.png'],
    ['the IPv6 loopback address', 'https://[::1]:4200/nuxeo/icons/x.png'],
  ])('refuses a loopback Nuxeo host written as %s', (_label, src) => {
    expect(
      resolveBrandingLogoUrl(src, 'http://localhost:4200/agentic-ui-config/bootstrap.json'),
    ).toBeNull();
  });

  /**
   * Review of PR 512. An IPv4 address embedded in IPv6 reaches the IPv4 host, and the parser
   * accepts all three embeddings — mapped, the deprecated compatible form, and translated — none
   * of which matches a check written against the IPv4 or `::1` spelling.
   */
  it.each([
    ['IPv4-mapped', 'https://[::ffff:127.0.0.1]:4200/nuxeo/icons/x.png'],
    ['IPv4-mapped, already canonical', 'https://[::ffff:7f00:1]:4200/nuxeo/icons/x.png'],
    ['IPv4-compatible (deprecated)', 'https://[::127.0.0.1]:4200/nuxeo/icons/x.png'],
    ['IPv4-translated', 'https://[::ffff:0:127.0.0.1]:4200/nuxeo/icons/x.png'],
    ['a fully written IPv6 loopback', 'https://[0:0:0:0:0:0:0:1]:4200/nuxeo/icons/x.png'],
    ['another mapped address in 127.0.0.0/8', 'https://[::ffff:127.0.0.2]:4200/nuxeo/icons/x.png'],
  ])('refuses a loopback Nuxeo host embedded in IPv6 as %s', (_label, src) => {
    expect(
      resolveBrandingLogoUrl(src, 'http://localhost:4200/agentic-ui-config/bootstrap.json'),
    ).toBeNull();
  });

  /** The embedding check must not swallow addresses that merely end in those bits. */
  it.each([
    ['a routable address whose low bits look like loopback', 'https://[2001:db8::7f00:1]/acme.svg'],
    ['a mapped address that is not loopback', 'https://[::ffff:10.0.0.5]/acme.svg'],
    ['an ordinary IPv6 host', 'https://[2001:db8::1]/acme.svg'],
    // Compared against the parser's own canonical form rather than the written one: it rewrites
    // an embedded IPv4 to hex groups, so `[::ffff:10.0.0.5]` comes back as `[::ffff:a00:5]`.
  ])('still allows %s on a loopback deployment', (_label, src) => {
    expect(
      resolveBrandingLogoUrl(src, 'http://localhost:4200/agentic-ui-config/bootstrap.json'),
    ).toBe(new URL(src).href);
  });

  /**
   * Second review of PR 512. Three ways the host comparison was still wrong, two of them
   * refusing logos that should load.
   */
  describe('second review of PR 512', () => {
    const onLoopback = 'http://localhost:4200/agentic-ui-config/bootstrap.json';

    it('allows a third-party host actually named "loopback"', () => {
      // The canonical form used to be the literal string 'loopback', which is itself a legal DNS
      // name, so this host collided with `localhost` and was refused.
      expect(resolveBrandingLogoUrl('https://loopback/acme.svg', onLoopback)).toBe(
        'https://loopback/acme.svg',
      );
    });

    it.each([
      ['a name merely ending in the word', 'https://mylocalhost/acme.svg'],
      ['a name with localhost as a label', 'https://localhost.example.com/acme.svg'],
    ])('allows %s', (_label, src) => {
      expect(resolveBrandingLogoUrl(src, onLoopback)).toBe(src);
    });

    it('refuses a .localhost subdomain, which resolves to loopback', () => {
      expect(
        resolveBrandingLogoUrl('https://tenant.localhost:4200/nuxeo/icons/x.png', onLoopback),
      ).toBeNull();
    });

    /** An embedded IPv4 names the same host whatever its spelling, loopback or not. */
    it('refuses an IPv4-mapped form of a non-loopback Nuxeo host', () => {
      const onIpv4 = 'https://10.0.0.5/agentic-ui-config/bootstrap.json';
      expect(
        resolveBrandingLogoUrl('https://[::ffff:10.0.0.5]/nuxeo/api/v1/me', onIpv4),
      ).toBeNull();
      expect(resolveBrandingLogoUrl('https://[::10.0.0.5]/nuxeo/api/v1/me', onIpv4)).toBeNull();
    });

    it('still allows a different IPv4 host, mapped or plain', () => {
      const onIpv4 = 'https://10.0.0.5/agentic-ui-config/bootstrap.json';
      for (const src of ['https://10.0.0.6/acme.svg', 'https://[::ffff:10.0.0.6]/acme.svg']) {
        expect(resolveBrandingLogoUrl(src, onIpv4)).toBe(new URL(src).href);
      }
    });

    /**
     * Seventh review round. Reading the low 32 bits of any address whose upper groups happen to be
     * `0` or `ffff` is not the same as recognising an IPv4 embedding: it decodes addresses that
     * embed nothing, so distinct hosts collapse onto one key and a valid logo is refused. Only the
     * three standardised embeddings carry an IPv4 address.
     */
    it('does not read an IPv4 address out of a host that embeds none', () => {
      // `::ffff:ffff:7f00:1` is its own address, not a mapped 127.0.0.1.
      const src = 'https://[::ffff:ffff:7f00:1]/acme.svg';
      expect(resolveBrandingLogoUrl(src, onLoopback)).toBe(new URL(src).href);
    });

    it('keeps two distinct addresses distinct when neither embeds IPv4', () => {
      // Both used to decode to `0.0.0.1` and so compared equal to each other.
      const config = 'https://[::ffff:0:0:0:1]/agentic-ui-config/bootstrap.json';
      const src = 'https://[::ffff:0:1]/acme.svg';
      expect(resolveBrandingLogoUrl(src, config)).toBe(new URL(src).href);
    });

    it('still refuses each of the three real embeddings of the Nuxeo host', () => {
      const onIpv4 = 'https://10.0.0.5/agentic-ui-config/bootstrap.json';
      for (const src of [
        'https://[::ffff:10.0.0.5]/nuxeo/api/v1/me', // mapped
        'https://[::10.0.0.5]/nuxeo/api/v1/me', // compatible, deprecated
        'https://[::ffff:0:10.0.0.5]/nuxeo/api/v1/me', // translated
      ]) {
        expect(resolveBrandingLogoUrl(src, onIpv4)).toBeNull();
      }
    });
  });

  it('still allows a third-party https logo when the deployment is on loopback', () => {
    expect(
      resolveBrandingLogoUrl(
        'https://cdn.example/acme.svg',
        'http://localhost:4200/agentic-ui-config/bootstrap.json',
      ),
    ).toBe('https://cdn.example/acme.svg');
  });

  // Defence in depth: these are also refused when the configuration is read, but the resolved
  // check must hold on its own.
  it.each([
    ['a tab hidden in a parent segment', '.\t./api/v1/me'],
    ['an encoded parent segment', '%2e%2e/api/v1/me'],
    ['a leading control character', '\u0001/nuxeo/api/v1/me'],
    ['a backslash traversal', '..\\..\\api\\v1\\me'],
  ])('refuses %s even when called directly', (_label, src) => {
    expect(resolveBrandingLogoUrl(src, configUrl)).toBeNull();
  });

  // Tomcat drops `;` path parameters from each segment before it collapses dot segments, so `..;x`
  // is an ordinary segment to the browser and a parent directory to the server.
  it.each([
    ['a path-parameter parent segment', '..;x/api/v1/me'],
    ['an empty path parameter', '..;/login.jsp'],
    ['an encoded parent with a path parameter', '%2e%2e;x/api/v1/me'],
    [
      'the same as an absolute https URL',
      'https://app.example/nuxeo/agentic-ui-config/..;/api/v1/me',
    ],
    ['an encoded semicolon, for a proxy that decodes first', '..%3b/api/v1/me'],
    ['an encoded slash', '..%2fapi/v1/me'],
    ['a double-encoded parent segment', '%252e%252e/api/v1/me'],
    [
      'a double-encoded parent as an absolute https URL',
      'https://app.example/nuxeo/agentic-ui-config/%252e%252e/api/v1/me',
    ],
    ['a malformed percent escape', 'acme%e0.svg'],
  ])('refuses %s on the configuration origin', (_label, src) => {
    expect(resolveBrandingLogoUrl(src, configUrl)).toBeNull();
  });

  it('still allows a file name the URL parser percent-encodes', () => {
    expect(resolveBrandingLogoUrl('Acme logo.svg', configUrl)).toBe(
      'https://app.example/nuxeo/agentic-ui-config/Acme%20logo.svg',
    );
  });

  it('refuses an unparseable URL', () => {
    expect(resolveBrandingLogoUrl('https://exa mple.com/acme.svg', configUrl)).toBeNull();
  });
});

/**
 * The reason function is the single implementation behind both the verdict and the explanation,
 * and nothing tested it directly — only its effect through `AppConfigService`. Third review round
 * of PR 512 asked whether the messages distinguish the underlying cases, which is a property of
 * this function, so it is asserted here.
 */
describe('describeBrandingLogoRefusal', () => {
  const configUrl = 'https://app.example/nuxeo/agentic-ui-config/bootstrap.json';
  const reasonFor = (src: string) => describeBrandingLogoRefusal(src, configUrl);

  it('says nothing about a src it accepts', () => {
    expect(reasonFor('assets/acme.svg')).toBeNull();
    expect(reasonFor('https://cdn.example/acme.svg')).toBeNull();
    expect(reasonFor('data:image/svg+xml,<svg/>')).toBeNull();
  });

  /** One distinct, administrator-readable reason per cause. */
  const CAUSES: ReadonlyArray<readonly [string, string]> = [
    ['blank', '   '],
    ['backslash', 'a\\b.svg'],
    ['control character', 'a\u0001b.svg'],
    ['data: URI that is not an image', 'data:text/html,<b>x'],
    ['http scheme', 'http://example.com/l.svg'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['absolute path', '/nuxeo/api/v1/me'],
    ['parent segment', '../x.svg'],
    ['query with no path', '?v=2'],
    ['outside the configuration directory', 'https://app.example/nuxeo/api/v1/me'],
    ['a Nuxeo host', 'https://app.example./nuxeo/api/v1/me'],
    // Fourth review round of PR 512: these are inside the directory and refused for how the
    // server would re-read the path, which is not the same thing as pointing outside it.
    ['a path parameter in a segment', 'acme;v=1.svg'],
    ['a percent escape that does not decode', 'acme%e0.svg'],
  ];

  it.each(CAUSES)('gives a reason for %s', (_label, src) => {
    expect(reasonFor(src)).toBeTruthy();
  });

  it('gives a different reason for every cause, so a log line identifies what went wrong', () => {
    const byReason = new Map<string, string[]>();
    for (const [label, src] of CAUSES) {
      const reason = reasonFor(src) ?? '(accepted)';
      byReason.set(reason, [...(byReason.get(reason) ?? []), label]);
    }
    const shared = [...byReason.entries()].filter(([, labels]) => labels.length > 1);
    expect(shared).toEqual([]);
  });

  it('names the scheme it refused, so javascript: is not reported as merely not-https', () => {
    expect(reasonFor('javascript:alert(1)')).toContain('javascript');
    expect(reasonFor('http://example.com/l.svg')).toContain('http');
  });

  /**
   * Fourth review round of PR 512. `isInsideDirectory` returned `false` both for a path that
   * really does leave the directory and for one that stays inside it but carries syntax the
   * server re-reads — and every one of those was reported as pointing outside the directory,
   * which for the second group is simply untrue.
   */
  describe('a path refused for its syntax is not reported as pointing outside the directory', () => {
    it('says a genuinely outside path points outside', () => {
      expect(reasonFor('https://app.example/nuxeo/api/v1/me')).toContain(
        'outside the configuration directory',
      );
    });

    it.each([
      ['a path parameter', 'acme;v=1.svg'],
      ['an encoded semicolon', 'acme%3bv=1.svg'],
      ['an encoded slash', 'brand%2facme.svg'],
    ])('blames how the server re-reads %s, not the directory', (_label, src) => {
      const reason = reasonFor(src);
      expect(reason).toBeTruthy();
      expect(reason).not.toContain('outside the configuration directory');
    });

    it('blames the escape when a segment does not decode', () => {
      const reason = reasonFor('acme%e0.svg');
      expect(reason).toContain('escape');
      expect(reason).not.toContain('outside the configuration directory');
    });
  });

  /**
   * Sixth review round of PR 512. A `..` segment is refused on the written form wherever it
   * resolves to, which is deliberate — the server may read the path differently from the browser.
   * The reason given claimed it "would leave the configuration directory", and that is a claim
   * about the resolved path: `assets/../acme.svg` carries a `..` and resolves *inside* the
   * directory, so for those the stated reason was untrue.
   */
  describe('a parent-directory segment is not reported as escaping the directory', () => {
    it.each([
      ['one cancelled by a preceding segment', 'assets/../acme.svg'],
      ['two cancelled by preceding segments', 'a/b/../../c.svg'],
    ])('refuses %s without claiming it leaves the directory', (_label, src) => {
      // Refused by the check on the written form. The resolved check alone would accept it —
      // it lands inside the directory — which is exactly why the form rule is not redundant,
      // and exactly why its reason must not borrow the resolved check's wording.
      expect(resolveBrandingLogoUrl(src, configUrl)).not.toBeNull();

      const reason = reasonFor(src);
      expect(reason).toContain('parent-directory segment');
      expect(reason).not.toMatch(/would leave|leaves|outside/);
    });

    it('still refuses one that does leave the directory, with the same reason', () => {
      expect(reasonFor('../x.svg')).toBe(reasonFor('assets/../acme.svg'));
    });
  });
});

/**
 * NXSAT-731 — the form rule for `sso.endpoints[].path`, asserted directly rather than only
 * through the merge, because the reason it gives is part of the contract: an administrator whose
 * button silently stopped rendering has nothing else to go on.
 *
 * The ticket suggested refusing the `//` and `/\` prefixes. That is why the tab, newline and
 * carriage-return cases are here: the URL parser deletes those from the input before it looks at
 * anything, so `/<TAB>/evil.example` passes a prefix check and still resolves to `evil.example`.
 */
describe('describeSsoEndpointPathForm', () => {
  const ACCEPTED: readonly string[] = [
    '/nuxeo/login/azure',
    '/nuxeo/sso-ok',
    '/nuxeo/oauth2/authorization/azure',
    // Trailing and leading whitespace: `startSamlLogin` trims, so the rule is checked on the
    // trimmed value and these are the same endpoint as the first one.
    '  /nuxeo/login/azure  ',
    // On the origin however the parser or the server reads it. `%2f` stays an escape in a path,
    // and a `..` cannot climb above the root, so neither reaches another host.
    '/%2f%2fevil.example',
    '/./%2e%2e//evil.example',
    '/ /evil.example',
    '/nuxeo/login/azure?tenant=acme#top',
  ];

  it.each(ACCEPTED.map((path) => [path] as const))('accepts %j', (path) => {
    expect(describeSsoEndpointPathForm(path)).toBeNull();
  });

  /** One distinct, administrator-readable reason per cause. */
  const CAUSES: ReadonlyArray<readonly [string, string]> = [
    ['blank', '   '],
    ['protocol-relative', '//evil.example/sso'],
    ['a backslash the parser rewrites as a separator', '/\\evil.example/sso'],
    ['a control character the parser deletes', '/\t/evil.example/sso'],
    ['an absolute https address', 'https://evil.example/sso'],
    ['a javascript scheme', 'javascript:alert(1)'],
    ['a path that is not absolute', 'nuxeo/login/azure'],
  ];

  it.each(CAUSES)('gives a reason for %s', (_label, path) => {
    expect(describeSsoEndpointPathForm(path)).toBeTruthy();
  });

  it('gives a different reason for every cause, so a log line identifies what went wrong', () => {
    const byReason = new Map<string, string[]>();
    for (const [label, path] of CAUSES) {
      const reason = describeSsoEndpointPathForm(path) ?? '(accepted)';
      byReason.set(reason, [...(byReason.get(reason) ?? []), label]);
    }
    expect([...byReason.entries()].filter(([, labels]) => labels.length > 1)).toEqual([]);
  });

  it('names the scheme it refused, so javascript: is not reported as merely not-a-path', () => {
    expect(describeSsoEndpointPathForm('javascript:alert(1)')).toContain('javascript');
    expect(describeSsoEndpointPathForm('https://evil.example/sso')).toContain('https');
  });

  /** Every shape that has defeated a check on a URL-ish configuration value in this repo. */
  const REFUSED_OFF_ORIGIN: ReadonlyArray<readonly [string, string]> = [
    ['the protocol-relative form the ticket reports', '//evil.example/sso'],
    ['a backslash in place of the second slash', '/\\evil.example/sso'],
    ['a backslash before a slash', '/\\/evil.example/sso'],
    ['a tab the parser deletes', '/\t/evil.example/sso'],
    ['a newline the parser deletes', '/\n/evil.example/sso'],
    ['a carriage return the parser deletes', '/\r/evil.example/sso'],
    ['a tab before the leading slash', '\t//evil.example/sso'],
    ['a NUL before the leading slash', '\u0000//evil.example/sso'],
    ['a DEL inside the prefix', '/\u007f/evil.example/sso'],
    ['an absolute address', 'https://evil.example/sso'],
    ['an absolute address with a leading space', ' https://evil.example/sso'],
    ['a javascript: URL', 'javascript:alert(1)'],
  ];

  it.each(REFUSED_OFF_ORIGIN)('refuses %s', (_label, path) => {
    expect(describeSsoEndpointPathForm(path)).toBeTruthy();
  });

  /**
   * The load-bearing assertion, and the one that makes this a rule rather than a list.
   *
   * The form check is a string rule; the thing it is supposed to guarantee is about the resolved
   * URL. Two rules that must agree, with nothing comparing them, is exactly how a check ends up
   * testing a proxy for the property in its own name — so this one resolves every accepted value
   * and asserts the origin did not move, against more than one base so a rule that happened to
   * suit one origin cannot pass.
   */
  it('accepts nothing that resolves onto another origin', () => {
    const bases = ['http://localhost:4200/', 'https://nuxeo.example:8443/', 'http://127.0.0.1/'];
    const every = [
      ...ACCEPTED,
      ...CAUSES.map(([, path]) => path),
      ...REFUSED_OFF_ORIGIN.map(([, path]) => path),
    ];

    for (const base of bases) {
      for (const path of every) {
        if (describeSsoEndpointPathForm(path) !== null) continue;
        const resolved = new URL(path.trim(), base);
        expect(resolved.origin, `${JSON.stringify(path)} against ${base}`).toBe(
          new URL(base).origin,
        );
      }
    }
  });
});

describe('nuxeoOriginsOf', () => {
  it('collects the application, API and server origins, skipping unset and unparseable ones', () => {
    const config = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      nuxeoApiOrigin: 'https://api.example',
      nuxeoServerUrl: 'https://server.example/nuxeo',
    };

    expect(nuxeoOriginsOf(config, 'https://app.example/nuxeo/agentic-ui/')).toEqual([
      'https://app.example',
      'https://api.example',
      'https://server.example',
    ]);
    expect(nuxeoOriginsOf(DEFAULT_APP_BOOTSTRAP_CONFIG, 'https://app.example/')).toEqual([
      'https://app.example',
    ]);
    expect(
      nuxeoOriginsOf(
        { ...DEFAULT_APP_BOOTSTRAP_CONFIG, nuxeoApiOrigin: 'not a url' },
        'https://a.example/',
      ),
    ).toEqual(['https://a.example']);
    expect(
      nuxeoOriginsOf(
        { ...DEFAULT_APP_BOOTSTRAP_CONFIG, nuxeoServerUrl: 'https://exa mple.com' },
        'https://a.example/',
      ),
    ).toEqual(['https://a.example']);
  });

  it('resolves protocol-relative origins against the application, as API requests do', () => {
    const config = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      nuxeoApiOrigin: '//api.example',
      nuxeoServerUrl: '//server.example/nuxeo',
    };

    expect(nuxeoOriginsOf(config, 'https://app.example/')).toEqual([
      'https://app.example',
      'https://api.example',
      'https://server.example',
    ]);
  });
});

describe('mergeBootstrapConfig', () => {
  it('returns the packaged defaults when nothing is configured', () => {
    expect(mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, undefined)).toEqual(
      DEFAULT_APP_BOOTSTRAP_CONFIG,
    );
  });

  it('overlays only the keys the customer set', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      branding: { applicationTitle: 'Acme Content' },
    });

    expect(merged.branding.applicationTitle).toBe('Acme Content');
    expect(merged.branding.documentTitle).toBe(DEFAULT_APP_BOOTSTRAP_CONFIG.branding.documentTitle);
    expect(merged.aiBackendUrl).toBe(DEFAULT_APP_BOOTSTRAP_CONFIG.aiBackendUrl);
  });

  /**
   * NXSAT-722. A product name and a browser tab title are always shown to someone, so the empty
   * string is not a value a customer can mean: it is a blank tab title, and an unnamed brand link
   * where `applicationTitle` is the accessible name.
   */
  describe('blank branding titles', () => {
    const branding = (patch: Record<string, unknown>) =>
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { branding: patch }).branding;
    const packaged = DEFAULT_APP_BOOTSTRAP_CONFIG.branding;

    it('keeps the packaged documentTitle for an empty string', () => {
      expect(branding({ documentTitle: '' }).documentTitle).toBe(packaged.documentTitle);
    });

    it('keeps the packaged documentTitle for a whitespace-only value', () => {
      expect(branding({ documentTitle: '   ' }).documentTitle).toBe(packaged.documentTitle);
      expect(branding({ documentTitle: '\t\n' }).documentTitle).toBe(packaged.documentTitle);
    });

    it('keeps the packaged applicationTitle for an empty or whitespace-only value', () => {
      expect(branding({ applicationTitle: '' }).applicationTitle).toBe(packaged.applicationTitle);
      expect(branding({ applicationTitle: '  ' }).applicationTitle).toBe(packaged.applicationTitle);
    });

    it('still applies a non-blank title, and one that merely has padding', () => {
      expect(branding({ documentTitle: 'Acme Portal' }).documentTitle).toBe('Acme Portal');
      expect(branding({ applicationTitle: ' Acme Insurance ' }).applicationTitle).toBe(
        ' Acme Insurance ',
      );
    });

    it('does not let a later blank fragment wipe out a title an earlier package set', () => {
      const configured = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
        branding: { documentTitle: 'Acme Portal', applicationTitle: 'Acme Insurance' },
      });

      const merged = mergeBootstrapConfig(configured, {
        branding: { documentTitle: '', applicationTitle: '   ' },
      });

      expect(merged.branding.documentTitle).toBe('Acme Portal');
      expect(merged.branding.applicationTitle).toBe('Acme Insurance');
    });

    it('leaves the logo and the other settings alone', () => {
      const merged = branding({ documentTitle: '', logo: { src: 'acme.svg', alt: 'Acme' } });

      expect(merged.logo).toEqual({ src: 'acme.svg', alt: 'Acme' });
      expect(merged.documentTitle).toBe(packaged.documentTitle);
    });
  });

  it('distinguishes an explicit null server URL from an absent one', () => {
    expect(
      mergeBootstrapConfig(
        { ...DEFAULT_APP_BOOTSTRAP_CONFIG, nuxeoServerUrl: 'https://nuxeo.example' },
        { nuxeoServerUrl: null },
      ).nuxeoServerUrl,
    ).toBeNull();

    expect(
      mergeBootstrapConfig(
        { ...DEFAULT_APP_BOOTSTRAP_CONFIG, nuxeoServerUrl: 'https://nuxeo.example' },
        {},
      ).nuxeoServerUrl,
    ).toBe('https://nuxeo.example');
  });

  it('restyles a packaged theme without restating the others', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [{ id: 'nuxeo', label: 'Acme', tokens: { '--mat-sys-primary': 'rebeccapurple' } }],
    });

    expect(merged.themes).toHaveLength(DEFAULT_APP_BOOTSTRAP_CONFIG.themes.length);
    const nuxeo = merged.themes.find((theme) => theme.id === 'nuxeo');
    expect(nuxeo?.label).toBe('Acme');
    expect(nuxeo?.tokens['--mat-sys-primary']).toBe('rebeccapurple');
    expect(merged.themes.find((theme) => theme.id === 'dark')?.label).toBe('Dark');
  });

  it('names the packaged themes by catalogue key, with the English as fallback', () => {
    for (const theme of DEFAULT_APP_BOOTSTRAP_CONFIG.themes) {
      expect(theme.labelKey, theme.id).toBe(`settings.themes.name.${theme.id}`);
    }
  });

  it('drops the packaged key when a customer relabels a theme, so their name shows as written', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [{ id: 'nuxeo', label: 'Acme' }],
    });

    const nuxeo = merged.themes.find((theme) => theme.id === 'nuxeo');
    expect(nuxeo?.label).toBe('Acme');
    expect(nuxeo?.labelKey).toBeUndefined();
    expect(merged.themes.find((theme) => theme.id === 'dark')?.labelKey).toBe(
      'settings.themes.name.dark',
    );
  });

  it('keeps the packaged key when a customer restyles a theme without renaming it', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [{ id: 'dark', tokens: { '--mat-sys-primary': 'teal' } }],
    });

    expect(merged.themes.find((theme) => theme.id === 'dark')?.labelKey).toBe(
      'settings.themes.name.dark',
    );
  });

  it('accepts a customer-supplied labelKey for their own theme', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [{ id: 'acme', label: 'Acme', labelKey: 'acme.theme' }],
    });

    expect(merged.themes.find((theme) => theme.id === 'acme')?.labelKey).toBe('acme.theme');
  });

  it('appends an entirely new theme and defaults its palette base', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [{ id: 'acme', label: 'Acme', tokens: { '--mat-sys-primary': 'teal' } }],
    });

    const acme = merged.themes.find((theme) => theme.id === 'acme');
    expect(acme?.base).toBe('nuxeo');
    expect(acme?.tokens['--mat-sys-primary']).toBe('teal');
  });

  // Error paths: a customer who saves nonsense must still get a working application.
  it.each([
    ['null', null],
    ['a string', 'not an object'],
    ['an array', [1, 2, 3]],
    ['a number', 42],
  ])('ignores a configuration document that is %s', (_label, patch) => {
    expect(mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, patch)).toEqual(
      DEFAULT_APP_BOOTSTRAP_CONFIG,
    );
  });

  it('ignores fields whose type is wrong rather than adopting them', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      nuxeoApiOrigin: 12,
      aiBackendUrl: { url: '/nuxeo' },
      availableLanguages: 'en',
      themes: 'all of them',
      branding: 'Acme',
    });

    expect(merged).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG);
  });

  it('drops theme entries with no usable id and non-string token values', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      themes: [
        { label: 'no id at all' },
        { id: '   ' },
        'not an object',
        { id: 'acme', tokens: { '--good': 'red', '--bad': { nested: true } } },
      ],
    });

    expect(merged.themes.map((theme) => theme.id)).toEqual([
      'nuxeo',
      'dark',
      'kawaii',
      'light',
      'acme',
    ]);
    expect(merged.themes.find((theme) => theme.id === 'acme')?.tokens).toEqual({ '--good': 'red' });
  });

  it('overlays only the integration operations the customer renamed', () => {
    const base = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: {
        knowledgeDiscoveryOperations: { getAllAgents: 'Acme.Agents', invoke: 'Acme.Invoke' },
      },
    });
    const merged = mergeBootstrapConfig(base, {
      integrations: { knowledgeDiscoveryOperations: { invoke: 'Acme.Invoke2' } },
    });

    expect(merged.integrations.knowledgeDiscoveryOperations).toEqual({
      getAllAgents: 'Acme.Agents',
      invoke: 'Acme.Invoke2',
    });
  });

  it('reads both ARender endpoints together', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: {
        arender: {
          viewerOrigin: 'https://arender.example',
          nuxeoInternalUrl: 'http://nuxeo/nuxeo',
        },
      },
    });

    expect(merged.integrations.arender).toEqual({
      viewerOrigin: 'https://arender.example',
      nuxeoInternalUrl: 'http://nuxeo/nuxeo',
    });
  });

  // Only `viewerOrigin` is required. A blank one is worse than `null`, because `fetch('')` resolves
  // against the application's own origin, so an availability probe reports a viewer that is not
  // deployed and that origin lands on the allow-list the server-supplied URL is checked against.
  it.each([
    ['only nuxeoInternalUrl', { nuxeoInternalUrl: 'http://nuxeo/nuxeo' }],
    ['a blank viewerOrigin', { viewerOrigin: '   ', nuxeoInternalUrl: 'http://nuxeo/nuxeo' }],
    ['neither endpoint', {}],
  ])('yields null for a manifest naming %s', (_label, arender) => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: { arender },
    });

    expect(merged.integrations.arender).toBeNull();
  });

  // `nuxeoInternalUrl` is vestigial under NEV 2026 — the connector resolves blobs itself from
  // `documentId` over OAuth2, so nothing reads it. Requiring it would force a deployment that
  // retired the nginx sidecar to invent a dummy value, or be silently left without a viewer.
  it.each([
    ['only viewerOrigin', { viewerOrigin: 'https://arender.example' }],
    ['a blank nuxeoInternalUrl', { viewerOrigin: 'https://arender.example', nuxeoInternalUrl: '' }],
  ])('configures the integration from %s alone', (_label, arender) => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: { arender },
    });

    expect(merged.integrations.arender?.viewerOrigin).toBe('https://arender.example');
  });

  it('lets an explicit null turn a configured integration off', () => {
    // `isRecord(null)` is false, so this used to fall through to the base and preserve the old
    // configuration — a higher-priority manifest could reconfigure ARender but never disable it,
    // which contradicts `null` meaning "no annotation viewer".
    const complete = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: {
        arender: { viewerOrigin: 'https://a.example', nuxeoInternalUrl: 'http://nuxeo/nuxeo' },
      },
    });

    const disabled = mergeBootstrapConfig(complete, { integrations: { arender: null } });

    expect(complete.integrations.arender).not.toBeNull();
    expect(disabled.integrations.arender).toBeNull();
  });

  it('leaves a configured integration alone when the key is absent', () => {
    // The counterpart: absent must not mean disabled, or every partial manifest would wipe it.
    const complete = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: {
        arender: { viewerOrigin: 'https://a.example', nuxeoInternalUrl: 'http://nuxeo/nuxeo' },
      },
    });

    const untouched = mergeBootstrapConfig(complete, { integrations: {} });

    expect(untouched.integrations.arender).toEqual(complete.integrations.arender);
  });

  it('lets a partial override merge over an already-complete configuration', () => {
    // It is the *result* that must be complete, not the patch. A deployment overriding only the
    // viewer origin on top of a complete base is a legitimate manifest, not a half configuration.
    const complete = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: {
        arender: { viewerOrigin: 'https://a.example', nuxeoInternalUrl: 'http://nuxeo/nuxeo' },
      },
    });

    const patched = mergeBootstrapConfig(complete, {
      integrations: { arender: { viewerOrigin: 'https://b.example' } },
    });

    expect(patched.integrations.arender).toEqual({
      viewerOrigin: 'https://b.example',
      nuxeoInternalUrl: 'http://nuxeo/nuxeo',
    });
  });

  it('reads session timings and rejects nonsensical ones', () => {
    expect(
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
        session: { idleTimeoutMs: 60_000, warningBeforeMs: 5_000 },
      }).session,
    ).toEqual({ idleTimeoutMs: 60_000, warningBeforeMs: 5_000 });

    expect(
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
        session: { idleTimeoutMs: -1, warningBeforeMs: 'soon' },
      }).session,
    ).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG.session);
  });

  it('reads the comment limit, keeps the default for anything but a whole positive number', () => {
    expect(DEFAULT_APP_BOOTSTRAP_CONFIG.comments).toEqual({ maxLength: null });
    expect(
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { comments: { maxLength: 1000 } })
        .comments,
    ).toEqual({ maxLength: 1000 });
    for (const maxLength of [0, -5, 2.5, '500', Number.POSITIVE_INFINITY]) {
      expect(
        mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { comments: { maxLength } }).comments,
      ).toEqual({ maxLength: null });
    }
    // A later fragment's null puts the compiled default back.
    const set = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { comments: { maxLength: 80 } });
    expect(mergeBootstrapConfig(set, { comments: { maxLength: null } }).comments).toEqual({
      maxLength: null,
    });
    expect(mergeBootstrapConfig(set, { comments: 'long' }).comments).toEqual({ maxLength: 80 });
  });

  it('keeps the rest of the comments config when it merges the limit (review 5032835979)', () => {
    // A field AppCommentsConfig does not have yet, standing for one it gains later.
    const base = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      comments: { maxLength: 80, later: 'kept' } as AppCommentsConfig,
    };
    expect(mergeBootstrapConfig(base, { comments: { maxLength: 40 } }).comments).toEqual({
      maxLength: 40,
      later: 'kept',
    });
    expect(mergeBootstrapConfig(base, { comments: { maxLength: null } }).comments).toEqual({
      maxLength: null,
      later: 'kept',
    });
    expect(mergeBootstrapConfig(base, { comments: { maxLength: -1 } }).comments).toEqual({
      maxLength: 80,
      later: 'kept',
    });
  });

  it('keeps only SSO endpoints that can actually be navigated to', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      sso: {
        endpoints: [
          { id: 'azure', label: 'Azure AD', path: '/nuxeo/oauth2/authorization/azure' },
          { id: 'no-path' },
          { path: '/nuxeo/no-id' },
          { id: 'relative', path: 'nuxeo/relative' },
          { id: 'unlabelled', path: '/nuxeo/unlabelled' },
        ],
        postLoginPath: '/browse',
      },
    });

    expect(merged.sso.endpoints).toEqual([
      { id: 'azure', label: 'Azure AD', path: '/nuxeo/oauth2/authorization/azure' },
      { id: 'unlabelled', label: 'unlabelled', path: '/nuxeo/unlabelled' },
    ]);
    expect(merged.sso.postLoginPath).toBe('/browse');
    expect(merged.sso.returnQueryParam).toBe(DEFAULT_APP_BOOTSTRAP_CONFIG.sso.returnQueryParam);
  });

  /**
   * NXSAT-731. `path.startsWith('/')` was the whole check, so `//evil.example/sso` passed it and
   * the sign-in page — pre-authentication, anonymous, the screen where a user types a password —
   * offered a button that left the application for a host the configuration author chose.
   *
   * The control is in the same assertion on purpose: a check that refuses everything would pass a
   * test that only looked at the attacks.
   */
  it('drops an SSO endpoint whose path would leave the application, and keeps the one that would not', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      sso: {
        endpoints: [
          { id: 'azure', label: 'Azure AD', path: '/nuxeo/login/azure' },
          { id: 'ok', label: 'Nuxeo SSO', path: '/nuxeo/sso-ok' },
          { id: 'company', label: 'Company SSO', path: '//evil.example/sso' },
          { id: 'backslash', label: 'Company SSO', path: '/\\evil.example/sso' },
          { id: 'tab', label: 'Company SSO', path: '/\t/evil.example/sso' },
        ],
      },
    });

    expect(merged.sso.endpoints).toEqual([
      { id: 'azure', label: 'Azure AD', path: '/nuxeo/login/azure' },
      { id: 'ok', label: 'Nuxeo SSO', path: '/nuxeo/sso-ok' },
    ]);
  });

  /**
   * Review of PR 519. The doc comment and the extensibility contract both claimed a refused entry
   * fell back to whatever `sso.endpoints` an earlier layer set — reasoning carried over from
   * `readLogo`, which really does return `base` on a refusal. `readSsoEndpoints` does not: a
   * contribution that writes the key at all supplies the whole list. The claim was prose nobody
   * compared to the branch, which is why it is now a test and not a sentence.
   *
   * The behaviour itself must not change. `"endpoints": []` is how a deployment turns SSO off, and
   * per-entry fallback would make that indistinguishable from "every entry was refused".
   */
  it('replaces an earlier list rather than falling back to it, even when every entry is refused', () => {
    const base = {
      ...DEFAULT_APP_BOOTSTRAP_CONFIG,
      sso: {
        ...DEFAULT_APP_BOOTSTRAP_CONFIG.sso,
        endpoints: [{ id: 'azure', label: 'Azure AD', path: '/nuxeo/login/azure' }],
      },
    };

    // One refused entry does not rescue the earlier list — the accepted ones replace it.
    expect(
      mergeBootstrapConfig(base, {
        sso: {
          endpoints: [
            { id: 'okta', label: 'Okta', path: '/nuxeo/login/okta' },
            { id: 'company', label: 'Company SSO', path: '//evil.example/sso' },
          ],
        },
      }).sso.endpoints,
    ).toEqual([{ id: 'okta', label: 'Okta', path: '/nuxeo/login/okta' }]);

    // Every entry refused leaves none, which is the same outcome as an explicit empty array.
    expect(
      mergeBootstrapConfig(base, {
        sso: { endpoints: [{ id: 'company', label: 'Company SSO', path: '//evil.example/sso' }] },
      }).sso.endpoints,
    ).toEqual([]);

    // A contribution that does not write the key keeps the earlier list, which is the one case
    // the old prose described correctly.
    expect(mergeBootstrapConfig(base, { sso: { postLoginPath: '/browse' } }).sso.endpoints).toEqual(
      base.sso.endpoints,
    );
  });

  it('lets a customer turn every SSO button off', () => {
    expect(
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { sso: { endpoints: [] } }).sso.endpoints,
    ).toEqual([]);
  });

  it('ignores integration, session and SSO sections of the wrong shape', () => {
    const merged = mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, {
      integrations: 'arender',
      session: 30,
      sso: ['azure'],
    });

    expect(merged.integrations).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG.integrations);
    expect(merged.session).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG.session);
    expect(merged.sso).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG.sso);
  });

  it('falls back to the packaged languages when the configured list is empty', () => {
    expect(
      mergeBootstrapConfig(DEFAULT_APP_BOOTSTRAP_CONFIG, { availableLanguages: [] })
        .availableLanguages,
    ).toEqual(DEFAULT_APP_BOOTSTRAP_CONFIG.availableLanguages);
  });
});

describe('resolveTheme', () => {
  it('returns the requested theme', () => {
    expect(resolveTheme(DEFAULT_APP_BOOTSTRAP_CONFIG, 'kawaii').id).toBe('kawaii');
  });

  it('falls back to the configured default for an unknown or absent id', () => {
    expect(resolveTheme(DEFAULT_APP_BOOTSTRAP_CONFIG, 'no-such-theme').id).toBe('nuxeo');
    expect(resolveTheme(DEFAULT_APP_BOOTSTRAP_CONFIG, null).id).toBe('nuxeo');
  });

  it('falls back to the first theme when the configured default does not exist', () => {
    const config = { ...DEFAULT_APP_BOOTSTRAP_CONFIG, defaultThemeId: 'missing' };
    expect(resolveTheme(config, null).id).toBe('nuxeo');
  });

  it('never returns undefined, even for an empty theme list', () => {
    const config = { ...DEFAULT_APP_BOOTSTRAP_CONFIG, themes: [] };
    expect(resolveTheme(config, 'anything').id).toBe('nuxeo');
  });
});
