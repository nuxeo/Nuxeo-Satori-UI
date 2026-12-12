import { OverlayContainer } from '@angular/cdk/overlay';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideNxsViewerFullscreenOverlays } from './viewer-fullscreen-overlays';

describe('provideNxsViewerFullscreenOverlays', () => {
  let fullscreen: Element | null;
  let container: HTMLElement;

  const enter = (element: Element | null): void => {
    fullscreen = element;
    document.dispatchEvent(new Event('fullscreenchange'));
  };

  beforeEach(() => {
    fullscreen = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreen,
    });
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideNxsViewerFullscreenOverlays()],
    });
    container = TestBed.inject(OverlayContainer).getContainerElement();
  });

  afterEach(() => {
    delete (document as { fullscreenEnabled?: boolean }).fullscreenEnabled;
    delete (document as { fullscreenElement?: Element | null }).fullscreenElement;
    document.body.innerHTML = '';
  });

  it('moves the overlays into the viewer while it is full screen, and back after', () => {
    const screen = document.createElement('section');
    screen.className = 'nxs-viewer__screen';
    document.body.append(screen);
    enter(screen);
    expect(container.parentElement).toBe(screen);
    enter(null);
    expect(container.parentElement).toBe(document.body);
  });

  it('leaves them on <body> for a video full screen inside a dialog, rather than throwing', () => {
    // A MatDialog's video lives inside the overlay container: moving the container into it is
    // moving it into its own descendant (HierarchyRequestError with the CDK's own container).
    const dialog = document.createElement('div');
    dialog.className = 'cdk-overlay-pane';
    const video = document.createElement('video');
    dialog.append(video);
    container.append(dialog);
    // The move runs in a fullscreenchange listener, whose exception reaches the window, not the
    // dispatch: record what the window reports.
    const errors: unknown[] = [];
    const record = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', record);
    try {
      enter(video);
    } finally {
      window.removeEventListener('error', record);
    }
    expect(errors).toEqual([]);
    expect(TestBed.inject(OverlayContainer)).toHaveProperty('getFullscreenElement');
    expect(
      (
        TestBed.inject(OverlayContainer) as unknown as { getFullscreenElement(): Element | null }
      ).getFullscreenElement(),
    ).toBeNull();
    expect(container.parentElement).toBe(document.body);
    expect(video.parentElement).toBe(dialog);
  });
});
