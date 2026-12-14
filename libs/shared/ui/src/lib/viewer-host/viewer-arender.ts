import { Injectable, inject, isDevMode } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { type Observable, catchError, map, of, startWith, switchMap, timeout } from 'rxjs';

import {
  type AppExtensionsService,
  EXTENSION_SLOTS,
  type ExtensionRuleContext,
  type ExtensionTabDescriptor,
} from '@nuxeo/satori-platform/extensions';
import {
  ARENDER_CONFIG,
  ARenderService,
  type NuxeoDocument,
  insecureAllowedForHost,
  navigableUrlOrNull,
} from '@nuxeo/satori-platform/nuxeo-client';

/** How long ARender has to answer before the viewer shows its own stage instead. */
export const VIEWER_ARENDER_TIMEOUT_MS = 15_000;

/** The setting `preferARender` is reported under when its rule is refused. */
const PREFER_ARENDER_SETTING = 'app.tabs.view.preferARender';

/**
 * The blob ARender is asked to show for a document, as `Document.ARenderGetPreviewerUrl` takes it:
 * `file:content`, or `null` for a document with nothing for it to show (a Note, a document with
 * no main file and no picture views). The document page and the full-screen viewer both ask this.
 */
export function arenderBlobXPath(doc: NuxeoDocument): string | null {
  if (doc.properties['note:note'] !== undefined && doc.properties['note:note'] !== null) {
    return null;
  }
  const fc = doc.properties['file:content'] as Record<string, unknown> | null;
  if (!fc || !(fc['digest'] ?? fc['data'])) {
    const pics = doc.properties['picture:views'] as unknown[] | undefined;
    if (!pics?.length) return null;
  }
  return 'file:content';
}

/**
 * Whether a manifest opts `doc` into ARender: the `preferARender` rule on the packaged View tab
 * (`app.tabs.view`). One switch for the document page's View tab and the full-screen viewer.
 *
 * Off unless a layer sets it. Manifest overrides are untyped JSON, so a missing or malformed rule
 * keeps the built-in viewer, and an unknown rule does not opt in (`evaluateOptInRule` fails
 * closed): a typo must not turn on a separately licensed viewer.
 */
export function preferARenderFor(
  extensions: AppExtensionsService,
  context: ExtensionRuleContext,
  doc: NuxeoDocument | null,
): boolean {
  const rule = extensions
    .resolve<ExtensionTabDescriptor>(EXTENSION_SLOTS.tabs, context)
    .find((tab) => tab.id === 'app.tabs.view')?.preferARender;
  if (
    !rule ||
    (typeof rule !== 'string' &&
      (typeof rule !== 'object' || Array.isArray(rule) || typeof rule.type !== 'string'))
  ) {
    return false;
  }
  return extensions.evaluateOptInRule(rule, { ...context, document: doc }, PREFER_ARENDER_SETTING);
}

/** What the full-screen viewer shows for a file opted into ARender. */
export type ViewerARenderFrame =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly url: SafeResourceUrl }
  | { readonly state: 'unavailable' };

/**
 * The ARender previewer for one file, as the full-screen viewer frames it.
 *
 * Runs the document page's chain: ARender reachable, then the server-built previewer URL
 * (`ARenderService`), within {@link VIEWER_ARENDER_TIMEOUT_MS}. Anything else is `unavailable`, and
 * the viewer shows its own stage: no configuration, ARender unreachable, the `nuxeo-arender` addon
 * absent (404), a URL that is not safe to frame, a stalled request.
 *
 * The URL is checked again here, at the point of trust, before it is bypassed into an iframe:
 * an http(s) URL on `viewerOrigin` and nowhere else. `ARenderService` checks the same; a
 * privilege boundary defended in one place is one refactor away from being undefended.
 */
@Injectable({ providedIn: 'root' })
export class ViewerARender {
  private readonly arender = inject(ARenderService);
  private readonly config = inject(ARENDER_CONFIG);
  private readonly sanitizer = inject(DomSanitizer);

  /** Whether a deployment has ARender configured at all: without it nothing is asked. */
  configured(): boolean {
    return !!this.config?.viewerOrigin?.trim();
  }

  /** `loading`, then `ready` with the URL to frame, or `unavailable`. Completes after either. */
  frame(doc: NuxeoDocument): Observable<ViewerARenderFrame> {
    const xpath = arenderBlobXPath(doc);
    const origin = this.config?.viewerOrigin;
    if (!xpath || !origin) return of({ state: 'unavailable' });
    const unavailable: ViewerARenderFrame = { state: 'unavailable' };
    return this.arender.isAvailable().pipe(
      switchMap((available) =>
        available ? this.arender.getPreviewerUrl(doc.uid, xpath) : of(null),
      ),
      timeout(VIEWER_ARENDER_TIMEOUT_MS),
      map((url): ViewerARenderFrame => {
        const safe = navigableUrlOrNull(url, {
          allowInsecure: insecureAllowedForHost(isDevMode()),
          allowedOrigins: [origin],
        });
        return safe
          ? { state: 'ready', url: this.sanitizer.bypassSecurityTrustResourceUrl(safe) }
          : unavailable;
      }),
      catchError(() => of(unavailable)),
      startWith<ViewerARenderFrame>({ state: 'loading' }),
    );
  }
}
