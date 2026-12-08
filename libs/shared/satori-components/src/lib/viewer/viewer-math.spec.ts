import { vi } from 'vitest';

import {
  nxsViewerFileList,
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

  it('leaves Escape to whatever handled it first (a property edit)', () => {
    expect(nxsViewerKeyAction(key('Escape', { defaultPrevented: true }), idle)).toBeNull();
  });

  it('leaves Escape to the browser in full screen', () => {
    expect(nxsViewerKeyAction(key('Escape'), { editing: false, fullscreen: true })).toBeNull();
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
