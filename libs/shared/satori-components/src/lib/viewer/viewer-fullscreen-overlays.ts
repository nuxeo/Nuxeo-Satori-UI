import { FullscreenOverlayContainer, OverlayContainer } from '@angular/cdk/overlay';
import { Injectable, type Provider } from '@angular/core';

/** The class on the viewer's screen, the one element whose full screen the overlays follow. */
const VIEWER_SCREEN = 'nxs-viewer__screen';

/**
 * The CDK's `FullscreenOverlayContainer`, but for the viewer's own full screen only. The CDK's
 * moves the container into whatever is full screen, and a video in a dialog (the attachment
 * preview) is full screen from inside that very container: appending the container to its own
 * descendant throws `HierarchyRequestError`. Anything but the viewer's screen leaves the container
 * on `<body>`, as the default container keeps it.
 */
@Injectable()
class NxsViewerFullscreenOverlayContainer extends FullscreenOverlayContainer {
  override getFullscreenElement(): Element {
    const element = super.getFullscreenElement();
    // The CDK's own method returns null outside full screen, whatever its declared type says.
    return (element?.classList.contains(VIEWER_SCREEN) ? element : null) as Element;
  }
}

/**
 * Keeps tooltips, menus and select panels visible while the viewer is in browser full screen.
 *
 * The browser shows only the full-screen element and what is inside it. Material and the CDK put
 * every overlay (a controls bar tooltip, the title bar's More menu, a property's select panel) in
 * one container at the end of `<body>`, outside the viewer, so in full screen they open unseen.
 * This moves that container into the viewer's screen while the viewer is full screen, and back
 * after. Anything else in full screen (a native video player) leaves it on `<body>`; outside full
 * screen it behaves as the default one.
 *
 * List it in the **application's root** providers (`bootstrapApplication` or `appConfig`).
 * `Overlay` and `OverlayContainer` are root singletons, so a component's or a route's providers
 * never reach them.
 */
export function provideNxsViewerFullscreenOverlays(): Provider {
  return { provide: OverlayContainer, useClass: NxsViewerFullscreenOverlayContainer };
}
