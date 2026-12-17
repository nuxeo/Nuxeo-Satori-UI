import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionComponentRegistry } from '@nuxeo/satori-platform/extensions';
import { NXS_STORYBOARD_ID, NxsStoryboardComponent } from '@nuxeo/satori-platform/components';
import { DocumentViewerComponent, type VideoSource } from './document-viewer.component';

describe('DocumentViewerComponent', () => {
  let fixture: ComponentFixture<DocumentViewerComponent>;
  let component: DocumentViewerComponent;

  beforeEach(async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);

    await TestBed.configureTestingModule({
      imports: [DocumentViewerComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    fixture = TestBed.createComponent(DocumentViewerComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  /** Zoneless signal inputs update synchronously; avoid whenStable (can hang on video elements in jsdom). */
  function render(): void {
    fixture.detectChanges();
  }

  describe('enhanced viewer recovery', () => {
    beforeEach(() => {
      const sanitizer = TestBed.inject(DomSanitizer);
      fixture.componentRef.setInput('viewerDocUid', 'doc-1');
      fixture.componentRef.setInput('rawBlobUrl', 'blob:pdf');
      fixture.componentRef.setInput('blobType', 'application/pdf');
      fixture.componentRef.setInput('mimeType', 'application/pdf');
      fixture.componentRef.setInput(
        'blobUrl',
        sanitizer.bypassSecurityTrustResourceUrl('blob:pdf'),
      );
      fixture.componentRef.setInput('annotationsTab', true);
    });

    it('opens the native preview from an unavailable annotations viewer and retries the same document', () => {
      const retry = vi.fn();
      component.retryARenderClicked.subscribe(retry);
      render();
      expect(fixture.nativeElement.querySelector('.viewer-placeholder')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
      fixture.nativeElement.querySelector('.open-standard-preview').click();
      render();
      expect(fixture.nativeElement.querySelector('iframe')?.getAttribute('src')).toBe('blob:pdf');
      expect(fixture.nativeElement.querySelector('.arender-frame')).toBeNull();
      fixture.nativeElement.querySelector('.retry-enhanced-viewer').click();
      expect(retry).toHaveBeenCalledOnce();
      expect(component.standardPreview()).toBe(false);
    });

    // NXSAT-886: an enhanced viewer that is not deployed is a state, not a failure. Nothing was
    // attempted (or nothing exists to attempt), so "We couldn't open the enhanced viewer" is wrong
    // and Try again cannot help. Each cause says what is missing instead.
    describe.each([
      ['not-configured', 'isn’t set up for this deployment'],
      ['invalid-config', 'address isn’t valid'],
      ['addon-missing', 'doesn’t have the enhanced viewer add-on installed'],
    ] as const)('when the enhanced viewer is absent (%s)', (issue, help) => {
      beforeEach(() => {
        fixture.componentRef.setInput('arenderIssue', issue);
      });

      it('says annotations are not available and names the missing piece, with no recovery actions', () => {
        render();
        const placeholder: HTMLElement = fixture.nativeElement.querySelector('.viewer-placeholder');
        expect(placeholder.textContent).toContain(
          'Annotations are not available for this document.',
        );
        expect(placeholder.textContent).toContain(help);
        expect(placeholder.textContent).toContain('Ask your administrator');
        expect(placeholder.textContent).not.toContain('couldn’t open the enhanced viewer');
        expect(placeholder.textContent).not.toContain('use the standard preview');
        expect(fixture.nativeElement.querySelector('.viewer-recovery')).toBeNull();
        expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).toBeNull();
        expect(fixture.nativeElement.querySelector('.open-standard-preview')).toBeNull();
      });

      it('shows no recovery bar in the View tab either, and keeps the built-in preview', () => {
        fixture.componentRef.setInput('annotationsTab', false);
        fixture.componentRef.setInput('preferARender', true);
        render();
        expect(fixture.nativeElement.querySelector('.viewer-recovery')).toBeNull();
        expect(fixture.nativeElement.querySelector('.viewer-placeholder')).toBeNull();
        expect(fixture.nativeElement.querySelector('iframe')?.getAttribute('src')).toBe('blob:pdf');
      });
    });

    // The failures an attempt can recover from keep the recovery bar. Pinning each one is what
    // stops "absent" from quietly growing to swallow them.
    describe.each(['unreachable', 'server-error', 'not-framable'] as const)(
      'when the enhanced viewer failed (%s)',
      (issue) => {
        beforeEach(() => {
          fixture.componentRef.setInput('arenderIssue', issue);
        });

        it('keeps the failure message with Try again and Open standard preview', () => {
          render();
          const placeholder: HTMLElement =
            fixture.nativeElement.querySelector('.viewer-placeholder');
          expect(placeholder.textContent).toContain('couldn’t open the enhanced viewer');
          expect(placeholder.textContent).not.toContain('Ask your administrator');
          expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
          expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).not.toBeNull();
          expect(fixture.nativeElement.querySelector('.open-standard-preview')).not.toBeNull();
        });
      },
    );

    it('treats an unknown issue (null) as a recoverable failure, as before', () => {
      fixture.componentRef.setInput('arenderIssue', null);
      render();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).not.toBeNull();
    });

    it('stops offering recovery as soon as the issue becomes an absence', () => {
      render();
      expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).not.toBeNull();
      fixture.componentRef.setInput('arenderIssue', 'addon-missing');
      render();
      expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).toBeNull();
      fixture.componentRef.setInput('arenderIssue', 'unreachable');
      render();
      expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).not.toBeNull();
    });

    it.each([false, true])(
      'shows NEV without recovery UI when a URL is available (Annotations=%s)',
      (annotations) => {
        fixture.componentRef.setInput('annotationsTab', annotations);
        fixture.componentRef.setInput('preferARender', !annotations);
        fixture.componentRef.setInput(
          'arenderUrl',
          TestBed.inject(DomSanitizer).bypassSecurityTrustResourceUrl(
            'https://nev.example/?documentId=doc-1',
          ),
        );
        render();
        expect(fixture.nativeElement.querySelector('.arender-frame')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('.viewer-recovery')).toBeNull();
        expect(fixture.nativeElement.querySelector('details, summary')).toBeNull();
        expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer')).toBeNull();
        expect(fixture.nativeElement.querySelector('.open-standard-preview')).toBeNull();
        fixture.componentRef.setInput('arenderUrl', null);
        render();
        fixture.nativeElement.querySelector('.open-standard-preview').click();
        render();
        expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('.arender-frame')).toBeNull();
        fixture.componentRef.setInput('viewerDocUid', 'doc-2');
        fixture.componentRef.setInput(
          'arenderUrl',
          TestBed.inject(DomSanitizer).bypassSecurityTrustResourceUrl(
            'https://nev.example/?documentId=doc-2',
          ),
        );
        render();
        expect(component.standardPreview()).toBe(false);
        expect(fixture.nativeElement.querySelector('.arender-frame')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('.viewer-recovery')).toBeNull();
      },
    );

    it('disables retry while connecting but still lets the user open the standard preview', () => {
      fixture.componentRef.setInput('arenderLoading', true);
      render();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.retry-enhanced-viewer').disabled).toBe(true);
      fixture.nativeElement.querySelector('.open-standard-preview').click();
      render();
      expect(fixture.nativeElement.querySelector('iframe')?.getAttribute('src')).toBe('blob:pdf');
    });

    it('removes connection guidance when a URL arrives and restores it if unavailable', () => {
      fixture.componentRef.setInput('arenderLoading', true);
      render();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
      fixture.componentRef.setInput('arenderLoading', false);
      fixture.componentRef.setInput(
        'arenderUrl',
        TestBed.inject(DomSanitizer).bypassSecurityTrustResourceUrl(
          'https://nev.example/?documentId=doc-1',
        ),
      );
      render();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).toBeNull();
      fixture.componentRef.setInput('arenderUrl', null);
      render();
      expect(fixture.nativeElement.querySelector('.viewer-recovery')).not.toBeNull();
    });

    it('does not offer a standard preview when no native content is available', () => {
      fixture.componentRef.setInput('blobUrl', null);
      render();
      expect(fixture.nativeElement.querySelector('.open-standard-preview')).toBeNull();
    });
  });

  it('uses video mode when transcoded sources exist without a blob URL (NXSAT-175)', async () => {
    const sources: VideoSource[] = [
      {
        url: 'blob:mock-video' as VideoSource['url'],
        mimeType: 'video/mp4',
        label: 'MP4 480p',
      },
    ];

    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', null);
    fixture.componentRef.setInput('previewUrl', null);
    fixture.componentRef.setInput('videoSources', sources);
    render();

    expect(component.contentType()).toBe('video');
    expect(component.showVideoInfoCard()).toBe(false);
  });

  it('shows the video info card when metadata is present', async () => {
    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', 'blob:mock-video' as VideoSource['url']);
    // Required alongside `blobUrl`: a non-null `blobUrl` takes the single-source video path, whose
    // `<video [src]>` is `SecurityContext.NONE` and so reads `rawBlobUrl`.
    fixture.componentRef.setInput('rawBlobUrl', 'blob:mock-video');
    fixture.componentRef.setInput('videoInfo', { duration: 12, width: 1920, height: 1080 });
    render();

    expect(component.contentType()).toBe('video');
    expect(component.showVideoInfoCard()).toBe(true);
  });

  it('returns none when no blob, preview, or video sources exist', async () => {
    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', null);
    fixture.componentRef.setInput('previewUrl', null);
    fixture.componentRef.setInput('videoSources', []);
    render();

    expect(component.contentType()).toBe('none');
  });

  it('shows storyboard strip when items exist without a blob URL (NXSAT-175)', async () => {
    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', null);
    fixture.componentRef.setInput('previewUrl', null);
    fixture.componentRef.setInput('videoSources', [
      { url: 'blob:mock-video' as VideoSource['url'], mimeType: 'video/mp4' },
    ]);
    fixture.componentRef.setInput('storyboard', [
      {
        timecode: 2,
        thumbnailUrl: 'blob:mock-thumb' as VideoSource['url'],
        label: '2s',
      },
    ]);
    render();

    expect(component.showVideoStoryboard()).toBe(true);
  });

  /**
   * The product's storyboard seeks only through `seekHandler` on the outlet's inputs. An outlet
   * sets inputs and cannot bind an output, so the `(seek)` binding in this template belongs to the
   * packaged fallback and says nothing about the registered path.
   *
   * Every other test here would stay green if that handler were dropped: the storyboard suite binds
   * `(seek)` on its own host, and the seek test below calls `seekTo()` directly. Clicking a frame in
   * the product would simply stop seeking. So this registers the packaged strip under its ID and
   * clicks a rendered frame.
   */
  it('seeks the video when a frame of the registered storyboard is clicked', async () => {
    TestBed.inject(ExtensionComponentRegistry).register({
      [NXS_STORYBOARD_ID]: NxsStoryboardComponent,
    });

    const sought: number[] = [];
    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', null);
    fixture.componentRef.setInput('previewUrl', null);
    fixture.componentRef.setInput('videoSources', [
      { url: 'blob:mock-video' as VideoSource['url'], mimeType: 'video/mp4' },
    ]);
    fixture.componentRef.setInput('storyboard', [
      { timecode: 2, thumbnailUrl: 'blob:mock-thumb', label: '2s' },
      { timecode: 17.5, thumbnailUrl: 'blob:mock-thumb-2', label: '17s' },
    ]);
    component.storyboardSeek.subscribe((timecode) => sought.push(timecode));
    render();
    // The outlet resolves through a promise, so the strip appears only on the round after the
    // microtask queue has drained.
    await fixture.whenStable();
    render();

    const videoEl = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();

    const frames = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'nxs-storyboard .nxs-storyboard__frame',
      ),
    );
    expect(frames).toHaveLength(2);

    frames[1].click();
    render();

    expect(videoEl.currentTime).toBe(17.5);
    expect(sought).toEqual([17.5]);
  });

  it('seeks without auto-playing (Web UI parity)', async () => {
    fixture.componentRef.setInput('mimeType', 'video/mp4');
    fixture.componentRef.setInput('blobUrl', 'blob:mock-video' as VideoSource['url']);
    fixture.componentRef.setInput('rawBlobUrl', 'blob:mock-video');
    fixture.componentRef.setInput('loading', false);
    render();

    const videoEl = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();
    const playSpy = vi.spyOn(videoEl, 'play').mockImplementation(() => Promise.resolve());

    component.seekTo(42.5);

    expect(videoEl.currentTime).toBe(42.5);
    expect(playSpy).not.toHaveBeenCalled();
  });

  // ---- rendered attributes, with a real sanitizer ---------------------------------------------
  //
  // These use `TestBed.inject(DomSanitizer)` and read the DOM attribute back. Both halves matter.
  //
  // `document-viewer.dispatch.spec.ts` substitutes `{ toString: () => value }` for a safe value,
  // which is a fake that behaves *correctly* in exactly the context where the real one breaks: a
  // `SecurityContext.NONE` binding never unwraps a `Safe*` value, so Angular assigns it and the
  // DOM coerces it with `toString()`. A stand-in whose `toString()` returns the bare URL therefore
  // renders a working `src`, while the genuine article renders
  // `"SafeValue must use [property]=binding: …"`. That is why audio playback and the
  // single-source video fallback were broken with a green test suite.
  describe('media bindings render a usable URL, not a SafeValue placeholder', () => {
    const RAW = 'blob:http://localhost/real-object-url';

    function trusted(): SafeResourceUrl {
      return TestBed.inject(DomSanitizer).bypassSecurityTrustResourceUrl(RAW);
    }

    it('renders the raw object URL into the audio fallback source', () => {
      fixture.componentRef.setInput('mimeType', 'audio/mpeg');
      fixture.componentRef.setInput('blobUrl', trusted());
      fixture.componentRef.setInput('rawBlobUrl', RAW);
      render();

      const audio = fixture.nativeElement.querySelector('audio') as HTMLAudioElement | null;
      expect(audio).not.toBeNull();
      expect(audio!.getAttribute('src')).toBe(RAW);
      expect(audio!.getAttribute('src')).not.toContain('SafeValue must use');
    });

    // `video[poster]` is the sixth NONE-context binding and the only one this suite did not cover.
    // It is also the one most able to regress unnoticed: section 0 of the plan records it as
    // *dormant* — `posterUrl` is only ever set to `null` today — so nothing in the app would
    // demonstrate a regression, and narrowing its type is the whole reason it is safe.
    it('renders the raw poster URL into video[poster], not a SafeValue placeholder', () => {
      const POSTER = 'blob:http://localhost/poster-object-url';
      fixture.componentRef.setInput('mimeType', 'video/mp4');
      fixture.componentRef.setInput('blobUrl', trusted());
      fixture.componentRef.setInput('rawBlobUrl', RAW);
      fixture.componentRef.setInput('videoSources', []);
      fixture.componentRef.setInput('posterUrl', POSTER);
      render();

      const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement | null;
      expect(video).not.toBeNull();
      expect(video!.getAttribute('poster')).toBe(POSTER);
      expect(video!.getAttribute('poster')).not.toContain('SafeValue must use');
    });

    it('renders the raw object URL into the single-source video fallback', () => {
      fixture.componentRef.setInput('mimeType', 'video/mp4');
      fixture.componentRef.setInput('blobUrl', trusted());
      fixture.componentRef.setInput('rawBlobUrl', RAW);
      fixture.componentRef.setInput('videoSources', []);
      render();

      const source = fixture.nativeElement.querySelector(
        'video source',
      ) as HTMLSourceElement | null;
      expect(source).not.toBeNull();
      expect(source!.getAttribute('src')).toBe(RAW);
      expect(source!.getAttribute('src')).not.toContain('SafeValue must use');
    });

    it('renders each transcoded source URL verbatim', () => {
      fixture.componentRef.setInput('mimeType', 'video/mp4');
      fixture.componentRef.setInput('blobUrl', null);
      fixture.componentRef.setInput('previewUrl', null);
      fixture.componentRef.setInput('videoSources', [
        { url: 'blob:http://localhost/mp4-480', mimeType: 'video/mp4', label: 'MP4 480p' },
      ] satisfies VideoSource[]);
      render();

      const source = fixture.nativeElement.querySelector(
        'video source',
      ) as HTMLSourceElement | null;
      expect(source).not.toBeNull();
      expect(source!.getAttribute('src')).toBe('blob:http://localhost/mp4-480');
      expect(source!.getAttribute('src')).not.toContain('SafeValue must use');
    });

    it('keeps the wrapped value on the pdf iframe, which throws on a raw string', () => {
      fixture.componentRef.setInput('mimeType', 'application/pdf');
      fixture.componentRef.setInput('blobUrl', trusted());
      fixture.componentRef.setInput('rawBlobUrl', RAW);
      // The served type has to agree, or the iframe branch is refused outright.
      fixture.componentRef.setInput('blobType', 'application/pdf');
      render();

      // RESOURCE_URL *does* run a sanitizer, which unwraps the marker — so the attribute is the
      // real URL here too. If this ever shows the placeholder, the two inputs have been swapped.
      const iframe = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement | null;
      expect(iframe).not.toBeNull();
      expect(iframe!.getAttribute('src')).toBe(RAW);
      expect(iframe!.getAttribute('src')).not.toContain('SafeValue must use');
    });
  });
});
