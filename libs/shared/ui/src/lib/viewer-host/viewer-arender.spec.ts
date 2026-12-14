import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { NEVER, type Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppExtensionsService } from '@nuxeo/satori-platform/extensions';
import {
  ARENDER_CONFIG,
  ARenderService,
  type ARenderConfig,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  VIEWER_ARENDER_TIMEOUT_MS,
  ViewerARender,
  type ViewerARenderFrame,
  arenderBlobXPath,
  preferARenderFor,
} from './viewer-arender';

const ORIGIN = 'https://arender.example';

function pdf(uid = 'a'): NuxeoDocument {
  return {
    uid,
    type: 'File',
    title: `${uid}.pdf`,
    path: `/ws/${uid}`,
    lastModified: '',
    properties: { 'file:content': { 'mime-type': 'application/pdf', digest: 'd1' } },
  };
}

describe('arenderBlobXPath', () => {
  it('asks for the main file, or the picture views when there is no main file', () => {
    expect(arenderBlobXPath(pdf())).toBe('file:content');
    const picture = { ...pdf(), properties: { 'file:content': null, 'picture:views': [{}] } };
    expect(arenderBlobXPath(picture)).toBe('file:content');
  });

  it('asks for nothing for a Note or a document with no file', () => {
    expect(arenderBlobXPath({ ...pdf(), properties: { 'note:note': 'x' } })).toBeNull();
    expect(arenderBlobXPath({ ...pdf(), properties: { 'file:content': null } })).toBeNull();
  });
});

describe('preferARenderFor', () => {
  function extensionsWith(preferARender: unknown) {
    const evaluateOptInRule = vi.fn(() => true);
    const extensions = {
      resolve: vi.fn(() => [{ id: 'app.tabs.view', preferARender }]),
      evaluateOptInRule,
    } as unknown as AppExtensionsService;
    return { extensions, evaluateOptInRule };
  }
  const context = { selection: [] } as never;

  it("evaluates the View tab's rule for the document, as an opt-in", () => {
    const { extensions, evaluateOptInRule } = extensionsWith({ type: 'core.true' });

    expect(preferARenderFor(extensions, context, pdf())).toBe(true);
    expect(evaluateOptInRule).toHaveBeenCalledWith(
      { type: 'core.true' },
      expect.objectContaining({ document: pdf() }),
      'app.tabs.view.preferARender',
    );
  });

  it('keeps the built-in viewer with no rule, or a malformed one', () => {
    for (const rule of [undefined, null, 42, [], { type: 7 }]) {
      const { extensions, evaluateOptInRule } = extensionsWith(rule);
      expect(preferARenderFor(extensions, context, pdf())).toBe(false);
      expect(evaluateOptInRule).not.toHaveBeenCalled();
    }
  });
});

describe('ViewerARender', () => {
  let isAvailable: ReturnType<typeof vi.fn>;
  let getPreviewerUrl: ReturnType<typeof vi.fn>;

  function setup(config: Partial<ARenderConfig> | null = { viewerOrigin: ORIGIN }): ViewerARender {
    isAvailable = vi.fn(() => of(true));
    getPreviewerUrl = vi.fn(() => of(`${ORIGIN}/arendergwt/?documentId=x`));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: ARENDER_CONFIG, useValue: config },
        { provide: ARenderService, useValue: { isAvailable, getPreviewerUrl } },
      ],
    });
    return TestBed.inject(ViewerARender);
  }

  function frames(source: Observable<ViewerARenderFrame>): ViewerARenderFrame['state'][] {
    const seen: ViewerARenderFrame['state'][] = [];
    source.subscribe((frame) => seen.push(frame.state));
    return seen;
  }

  beforeEach(() => setup());

  it('frames the previewer URL the server returns on viewerOrigin', () => {
    const arender = setup();
    const trust = vi.spyOn(TestBed.inject(DomSanitizer), 'bypassSecurityTrustResourceUrl');
    let last: ViewerARenderFrame | undefined;

    arender.frame(pdf()).subscribe((frame) => (last = frame));

    expect(getPreviewerUrl).toHaveBeenCalledWith('a', 'file:content');
    expect(last?.state).toBe('ready');
    expect(trust).toHaveBeenCalledWith(`${ORIGIN}/arendergwt/?documentId=x`);
  });

  it('says loading first, then ready', () => {
    expect(frames(setup().frame(pdf()))).toEqual(['loading', 'ready']);
  });

  it('is unavailable without asking anything when ARender is not configured', () => {
    const arender = setup(null);

    expect(arender.configured()).toBe(false);
    expect(frames(arender.frame(pdf()))).toEqual(['unavailable']);
    expect(isAvailable).not.toHaveBeenCalled();
  });

  it('is unavailable for a document with nothing to show', () => {
    expect(frames(setup().frame({ ...pdf(), properties: { 'note:note': 'x' } }))).toEqual([
      'unavailable',
    ]);
    expect(isAvailable).not.toHaveBeenCalled();
  });

  it('is unavailable when ARender cannot be reached', () => {
    const arender = setup();
    isAvailable.mockReturnValue(of(false));

    expect(frames(arender.frame(pdf()))).toEqual(['loading', 'unavailable']);
    expect(getPreviewerUrl).not.toHaveBeenCalled();
  });

  it('is unavailable when the server has no previewer URL (the addon is absent)', () => {
    const arender = setup();
    getPreviewerUrl.mockReturnValue(of(null));

    expect(frames(arender.frame(pdf()))).toEqual(['loading', 'unavailable']);
  });

  it('is unavailable when the request fails', () => {
    const arender = setup();
    getPreviewerUrl.mockReturnValue(throwError(() => new Error('500')));

    expect(frames(arender.frame(pdf()))).toEqual(['loading', 'unavailable']);
  });

  it('never frames a URL off viewerOrigin, or one that is not http(s)', () => {
    for (const url of ['https://evil.example/arender', 'javascript:alert(1)']) {
      const arender = setup();
      getPreviewerUrl.mockReturnValue(of(url));
      const trust = vi.spyOn(TestBed.inject(DomSanitizer), 'bypassSecurityTrustResourceUrl');

      expect(frames(arender.frame(pdf()))).toEqual(['loading', 'unavailable']);
      expect(trust).not.toHaveBeenCalled();
    }
  });

  it('is unavailable when ARender does not answer in time', () => {
    vi.useFakeTimers();
    try {
      const arender = setup();
      isAvailable.mockReturnValue(NEVER);
      const seen = frames(arender.frame(pdf()));

      vi.advanceTimersByTime(VIEWER_ARENDER_TIMEOUT_MS - 1);
      expect(seen).toEqual(['loading']);
      vi.advanceTimersByTime(1);
      expect(seen).toEqual(['loading', 'unavailable']);
    } finally {
      vi.useRealTimers();
    }
  });
});
