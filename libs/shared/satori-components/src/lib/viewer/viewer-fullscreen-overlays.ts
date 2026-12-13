import { FullscreenOverlayContainer, OverlayContainer } from '@angular/cdk/overlay';
import type { Provider } from '@angular/core';

/**
 * Keeps tooltips, menus and select panels visible while the viewer is in browser full screen.
 *
 * The browser shows only the full-screen element and what is inside it. Material and the CDK put
 * every overlay (a controls bar tooltip, the title bar's More menu, a property's select panel) in
 * one container at the end of `<body>`, outside the viewer, so in full screen they open unseen.
 * The CDK's `FullscreenOverlayContainer` moves that container into whatever element is full
 * screen, and back out after; outside full screen it behaves as the default one.
 *
 * List it in the **application's root** providers (`bootstrapApplication` or `appConfig`).
 * `Overlay` and `OverlayContainer` are root singletons, so a component's or a route's providers
 * never reach them.
 */
export function provideNxsViewerFullscreenOverlays(): Provider {
  return { provide: OverlayContainer, useClass: FullscreenOverlayContainer };
}
