import { vi } from 'vitest';

import {
  nxsViewerCovers,
  nxsViewerFileList,
  nxsViewerHideBackground,
  nxsViewerHidesReachable,
  nxsViewerKeyAction,
  nxsViewerReturnFocus,
  nxsViewerStepFile,
} from './viewer-math';

interface File {
  readonly id: string;
  readonly folder?: boolean;
}

describe('nxsViewerFileList', () => {
  const a: File = { id: 'a' };
  const b: File = { id: 'b' };
  const folder: File = { id: 'f', folder: true };
  const c: File = { id: 'c' };
  const options = {
    isFolder: (file: File) => !!file.folder,
    sameFile: (x: File, y: File) => x.id === y.id,
  };

  it('steps through the visible files in order, without folders', () => {
    expect(nxsViewerFileList([a, folder, b, c], b, options)).toEqual({
      files: [a, b, c],
      index: 1,
    });
  });

  it('adds the opened file at the end when it is not visible', () => {
    const cited: File = { id: 'z' };
    expect(nxsViewerFileList([a, b], cited, options)).toEqual({ files: [a, b, cited], index: 2 });
  });

  it('finds the opened file by sameFile, not by object', () => {
    expect(nxsViewerFileList([a, b], { id: 'b' }, options).index).toBe(1);
  });

  it('lists a file once when the page shows it twice', () => {
    expect(nxsViewerFileList([a, { id: 'a' }, b], a, options).files).toEqual([a, b]);
  });

  it('compares by object and keeps folders without options', () => {
    expect(nxsViewerFileList([a, folder], folder)).toEqual({ files: [a, folder], index: 1 });
    expect(nxsViewerFileList([a], { id: 'a' })).toEqual({ files: [a, { id: 'a' }], index: 1 });
  });

  it('is the opened file alone when nothing is visible', () => {
    expect(nxsViewerFileList([], a, options)).toEqual({ files: [a], index: 0 });
  });
});

describe('nxsViewerStepFile', () => {
  it.each([
    ['forward', 1, 3, 1, 2],
    ['back', 1, 3, -1, 0],
    ['past the last file', 2, 3, 1, null],
    ['before the first file', 0, 3, -1, null],
    ['with one file', 0, 1, 1, null],
    ['from a broken index', Number.NaN, 3, 1, null],
  ])('steps %s', (_case, index, count, offset, expected) => {
    expect(nxsViewerStepFile(index, count, offset)).toBe(expected);
  });

  it.each([
    ['still loading (NaN)', Number.NaN],
    ['zero', 0],
    ['a fraction', 2.5],
    ['negative', -3],
    ['infinite', Number.POSITIVE_INFINITY],
  ])('steps nowhere while the count is %s', (_case, count) => {
    expect(nxsViewerStepFile(0, count, 1)).toBeNull();
    expect(nxsViewerStepFile(1, count, -1)).toBeNull();
  });
});

describe('nxsViewerKeyAction', () => {
  const idle = { editing: false, fullscreen: false };
  const key = (key: string, extra: Partial<Parameters<typeof nxsViewerKeyAction>[0]> = {}) => ({
    key,
    defaultPrevented: false,
    target: document.body,
    ...extra,
  });

  it('closes on Escape', () => {
    expect(nxsViewerKeyAction(key('Escape'), idle)).toBe('close');
  });

  it('leaves Left and Right to a file area that scrolls sideways, still closing on Escape', () => {
    const panning = { ...idle, pansSideways: true };
    expect(nxsViewerKeyAction(key('ArrowLeft'), panning)).toBeNull();
    expect(nxsViewerKeyAction(key('ArrowRight'), panning)).toBeNull();
    expect(nxsViewerKeyAction(key('Escape'), panning)).toBe('close');
    expect(nxsViewerKeyAction(key('ArrowRight'), { ...idle, pansSideways: false })).toBe('next');
  });

  it('steps by the layout direction: Left is Next right to left', () => {
    expect(nxsViewerKeyAction(key('ArrowRight'), idle)).toBe('next');
    expect(nxsViewerKeyAction(key('ArrowLeft'), idle)).toBe('previous');
    const rtl = { ...idle, rtl: true };
    expect(nxsViewerKeyAction(key('ArrowLeft'), rtl)).toBe('next');
    expect(nxsViewerKeyAction(key('ArrowRight'), rtl)).toBe('previous');
  });

  it('leaves Escape to whatever handled it first (a property edit)', () => {
    expect(nxsViewerKeyAction(key('Escape', { defaultPrevented: true }), idle)).toBeNull();
  });

  it('leaves Escape to the browser in full screen', () => {
    expect(nxsViewerKeyAction(key('Escape'), { editing: false, fullscreen: true })).toBeNull();
  });

  it('leaves Left and Right to an overlay and to widgets whose items they walk', () => {
    // In browser full screen the overlay container moves inside the viewer, so a key in the More
    // menu bubbles to it; it must not change the file under the menu.
    document.body.innerHTML = `
      <div class="cdk-overlay-container"><div class="cdk-overlay-pane"><button id="item"></button></div></div>
      <div role="menu"><button id="menuitem" role="menuitem"></button></div>
      <div role="listbox"><div id="option" role="option"></div></div>
      <div role="tablist"><button id="tab" role="tab"></button></div>
      <div role="radiogroup"><button id="radio" role="radio"></button></div>
      <button id="plain"></button>`;
    try {
      const at = (id: string) => key('ArrowRight', { target: document.getElementById(id) });
      for (const id of ['item', 'menuitem', 'option', 'tab', 'radio']) {
        expect(nxsViewerKeyAction(at(id), idle)).toBeNull();
      }
      expect(nxsViewerKeyAction(at('plain'), idle)).toBe('next');
    } finally {
      document.body.replaceChildren();
    }
  });

  it('steps files with Left and Right', () => {
    expect(nxsViewerKeyAction(key('ArrowLeft'), idle)).toBe('previous');
    expect(nxsViewerKeyAction(key('ArrowRight'), idle)).toBe('next');
  });

  it('ignores other keys', () => {
    expect(nxsViewerKeyAction(key('ArrowUp'), idle)).toBeNull();
    expect(nxsViewerKeyAction(key('Enter'), idle)).toBeNull();
  });

  it('does not step files while a property is being edited', () => {
    expect(nxsViewerKeyAction(key('ArrowRight'), { editing: true, fullscreen: false })).toBeNull();
  });

  it('does not step files with a modifier held', () => {
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      expect(nxsViewerKeyAction(key('ArrowRight', { [modifier]: true }), idle)).toBeNull();
    }
  });

  it.each([
    ['a text field', '<input type="text">'],
    ['a text area', '<textarea></textarea>'],
    ['a select', '<select></select>'],
    ['a video', '<video></video>'],
    ['editable text', '<div contenteditable="true"></div>'],
    ['a slider', '<div role="slider"></div>'],
    ['a spin button', '<div role="spinbutton"></div>'],
  ])('leaves arrows to %s', (_case, html) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    expect(
      nxsViewerKeyAction(key('ArrowLeft', { target: host.firstElementChild }), idle),
    ).toBeNull();
  });

  it('leaves arrows to a control inside a video player', () => {
    const video = document.createElement('video');
    const inner = document.createElement('span');
    video.appendChild(inner);
    expect(nxsViewerKeyAction(key('ArrowLeft', { target: inner }), idle)).toBeNull();
  });

  it('steps files with focus on a button or with no element target', () => {
    const button = document.createElement('button');
    expect(nxsViewerKeyAction(key('ArrowRight', { target: button }), idle)).toBe('next');
    expect(nxsViewerKeyAction(key('ArrowRight', { target: null }), idle)).toBe('next');
  });
});

describe('nxsViewerReturnFocus', () => {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    document.body.appendChild(element);
    return element;
  };

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('focuses the first candidate still on the page', () => {
    const gone = document.createElement('button');
    const row = add('div');
    row.tabIndex = -1;
    const opener = add('button');
    expect(nxsViewerReturnFocus([gone, null, row, opener])).toBe(row);
    expect(document.activeElement).toBe(row);
  });

  it('passes over a disabled eye button that is still on the page', () => {
    const eye = add('button');
    eye.disabled = true;
    const row = add('button');
    expect(nxsViewerReturnFocus([eye, row])).toBe(row);
    expect(document.activeElement).toBe(row);
  });

  it('passes over a hidden eye button whose focus() does nothing', () => {
    // A browser ignores focus() on a display: none element; jsdom does not lay out, so the stub
    // stands in for that.
    const eye = add('button');
    eye.hidden = true;
    vi.spyOn(eye, 'focus').mockImplementation(() => undefined);
    const row = add('button');
    const opener = add('button');
    expect(nxsViewerReturnFocus([eye, row, opener])).toBe(row);
    expect(document.activeElement).toBe(row);
  });

  it('is null when no candidate takes focus', () => {
    const disabled = add('button');
    disabled.disabled = true;
    expect(
      nxsViewerReturnFocus([undefined, document.createElement('button'), disabled]),
    ).toBeNull();
    expect(nxsViewerReturnFocus([])).toBeNull();
  });
});

describe('nxsViewerCovers', () => {
  const box = (left: number, right: number, top = 0, bottom = 600) => ({
    left,
    right,
    top,
    bottom,
  });

  it('covers an element only when it spans all of it', () => {
    expect(nxsViewerCovers(box(32, 400), box(112, 400))).toBe(true);
    expect(nxsViewerCovers(box(32, 400), box(0, 112))).toBe(false);
    expect(nxsViewerCovers(box(32, 400), box(112, 400, 0, 700))).toBe(false);
  });

  it('absorbs half a pixel of sub-pixel layout, and never covers nothing', () => {
    expect(nxsViewerCovers(box(112.4, 400), box(112, 400))).toBe(true);
    expect(nxsViewerCovers(box(113, 400), box(112, 400))).toBe(false);
    expect(nxsViewerCovers(box(0, 0), box(0, 0))).toBe(false);
    expect(nxsViewerCovers(box(0, 400), box(50, 50))).toBe(false);
  });
});

describe('nxsViewerHidesReachable', () => {
  const box = (left: number, right: number, top = 0, bottom = 600) => ({
    left,
    right,
    top,
    bottom,
  });
  // At 375px the 368px panel starts at 7px: a 7px strip of the 112px Pages column shows.
  const panel = box(7, 375);
  const column = box(0, 112);

  it('hides a container whose every focusable part lies under the panel', () => {
    const thumbnails = [box(12, 100, 8, 140), box(12, 100, 148, 280), box(12, 100, 900, 1032)];
    expect(nxsViewerCovers(panel, column)).toBe(false);
    expect(nxsViewerHidesReachable(panel, column, thumbnails)).toBe(true);
  });

  it('keeps a container whose focusable part shows, or that has none', () => {
    expect(nxsViewerHidesReachable(panel, column, [box(12, 100), box(2, 100)])).toBe(false);
    expect(nxsViewerHidesReachable(panel, column, [])).toBe(false);
    // Parts with no box (display: none) are passed over.
    expect(nxsViewerHidesReachable(panel, column, [box(0, 0, 0, 0)])).toBe(false);
  });

  it('keeps a container whose part lies to its side, where scrolling can bring it', () => {
    expect(nxsViewerHidesReachable(box(100, 900), box(0, 900), [box(-400, -10)])).toBe(false);
  });

  it('needs the panel to span the container from top to bottom', () => {
    expect(nxsViewerHidesReachable(box(7, 375, 100, 600), column, [box(12, 100)])).toBe(false);
  });

  it('hides what the panel covers outright', () => {
    expect(nxsViewerHidesReachable(box(0, 400), column, [])).toBe(true);
  });
});

describe('nxsViewerHideBackground', () => {
  afterEach(() => document.body.replaceChildren());

  it('hides the siblings along the path to <body>, and puts them back', () => {
    document.body.innerHTML = `
      <main id="app"><nav id="nav"></nav><div id="host"><div id="viewer"></div></div></main>
      <aside id="other"></aside>
      <div class="cdk-overlay-container"><div class="cdk-overlay-pane"></div></div>
      <div id="live" aria-live="polite"></div>
      <script id="script"></script>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    const show = nxsViewerHideBackground(byId('viewer'));
    expect(byId('nav').getAttribute('aria-hidden')).toBe('true');
    expect(byId('other').getAttribute('aria-hidden')).toBe('true');
    expect(byId('app').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('host').hasAttribute('aria-hidden')).toBe(false);
    expect(document.querySelector('.cdk-overlay-container')?.hasAttribute('aria-hidden')).toBe(
      false,
    );
    expect(byId('live').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('script').hasAttribute('aria-hidden')).toBe(false);
    // Inert too: aria-hidden alone leaves a background control focusable from script.
    expect(byId('nav').hasAttribute('inert')).toBe(true);
    expect(byId('other').hasAttribute('inert')).toBe(true);
    expect(byId('app').hasAttribute('inert')).toBe(false);
    expect(document.querySelector('.cdk-overlay-container')?.hasAttribute('inert')).toBe(false);
    expect(byId('live').hasAttribute('inert')).toBe(false);
    show();
    expect(document.querySelectorAll('[aria-hidden]')).toHaveLength(0);
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
  });

  it('gives each sibling back the aria-hidden and inert it had before', () => {
    document.body.innerHTML = `
      <div id="hidden" aria-hidden="true"><button id="hidden-button"></button></div>
      <div id="inert" inert></div>
      <div id="shown" aria-hidden="false"></div>
      <div id="viewer"></div>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    const show = nxsViewerHideBackground(byId('viewer'));
    // Already hidden from assistive technology, but its button could still take focus: inert now.
    expect(byId('hidden').hasAttribute('inert')).toBe(true);
    expect(byId('inert').getAttribute('aria-hidden')).toBe('true');
    expect(byId('shown').getAttribute('aria-hidden')).toBe('true');
    show();
    expect(byId('hidden').getAttribute('aria-hidden')).toBe('true');
    expect(byId('hidden').hasAttribute('inert')).toBe(false);
    expect(byId('inert').hasAttribute('inert')).toBe(true);
    expect(byId('inert').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('shown').getAttribute('aria-hidden')).toBe('false');
  });

  it('hides a sibling rendered after the viewer opened, until it closes', async () => {
    document.body.innerHTML = `<main id="app"><div id="host"><div id="viewer"></div></div></main>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    const show = nxsViewerHideBackground(byId('viewer'));
    const make = (parent: Element, setup: (element: HTMLElement) => void = () => undefined) => {
      const element = document.createElement('div');
      setup(element);
      parent.append(element);
      return element;
    };
    // A selection bar the shell renders behind an @if, beside the viewer's host and at <body>.
    const bar = make(byId('app'));
    const late = make(document.body, (element) => element.setAttribute('aria-hidden', 'false'));
    const overlays = make(document.body, (element) =>
      element.classList.add('cdk-overlay-container'),
    );
    const announcer = make(document.body, (element) => element.setAttribute('aria-live', 'polite'));
    await Promise.resolve();
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(bar.hasAttribute('inert')).toBe(true);
    expect(late.hasAttribute('inert')).toBe(true);
    expect(overlays.hasAttribute('inert')).toBe(false);
    expect(overlays.hasAttribute('aria-hidden')).toBe(false);
    expect(announcer.hasAttribute('inert')).toBe(false);
    // Inside the viewer's own host, nothing is touched.
    const inside = make(byId('viewer'));
    await Promise.resolve();
    expect(inside.hasAttribute('inert')).toBe(false);
    show();
    expect(bar.hasAttribute('inert')).toBe(false);
    expect(bar.hasAttribute('aria-hidden')).toBe(false);
    expect(late.getAttribute('aria-hidden')).toBe('false');
    // Closed: what is added now stays as it is.
    const after = make(document.body);
    await Promise.resolve();
    expect(after.hasAttribute('inert')).toBe(false);
  });

  it('leaves the other overlays alone when the viewer is itself in the overlay container', () => {
    document.body.innerHTML = `
      <main id="app"></main>
      <div class="cdk-overlay-container">
        <div id="menu" class="cdk-overlay-pane"></div>
        <div class="cdk-overlay-pane"><div id="viewer"></div></div>
      </div>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    const show = nxsViewerHideBackground(byId('viewer'));
    expect(byId('app').getAttribute('aria-hidden')).toBe('true');
    expect(byId('menu').hasAttribute('aria-hidden')).toBe(false);
    expect(byId('menu').hasAttribute('inert')).toBe(false);
    show();
    expect(byId('app').hasAttribute('aria-hidden')).toBe(false);
  });
});
