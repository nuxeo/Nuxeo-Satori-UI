import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { NxsViewerLauncher, provideNxsViewerLauncher } from './viewer-launcher.service';

interface File {
  readonly id: string;
  readonly folder?: boolean;
}

describe('NxsViewerLauncher', () => {
  let launcher: NxsViewerLauncher;
  const a: File = { id: 'a' };
  const folder: File = { id: 'f', folder: true };
  const b: File = { id: 'b' };
  const button = (): HTMLButtonElement => {
    const element = document.createElement('button');
    document.body.appendChild(element);
    return element;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideNxsViewerLauncher()],
    });
    launcher = TestBed.inject(NxsViewerLauncher);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is closed until a page opens it', () => {
    expect(launcher.isOpen()).toBe(false);
    expect(launcher.session()).toBeNull();
  });

  it('opens on a file among the visible files, without folders', () => {
    const session = launcher.open({
      visibleFiles: [a, folder, b],
      file: b,
      isFolder: (file) => !!file.folder,
    });
    expect(session).toEqual({ files: [a, b], index: 1 });
    expect(launcher.session()).toEqual({ files: [a, b], index: 1 });
    expect(launcher.isOpen()).toBe(true);
  });

  it('puts focus back on the first return target still on the page', () => {
    const eye = button();
    const row = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye, row] });
    eye.remove();
    launcher.close();
    expect(document.activeElement).toBe(row);
    expect(launcher.isOpen()).toBe(false);
  });

  it('passes over an eye button that is on the page but disabled', () => {
    const eye = button();
    const row = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye, row] });
    eye.disabled = true;
    launcher.close();
    expect(document.activeElement).toBe(row);
  });

  it('puts focus back where it was when no return target is left', () => {
    const opener = button();
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [null] });
    (document.activeElement as HTMLElement).blur();
    launcher.close();
    expect(document.activeElement).toBe(opener);
  });

  it('does nothing when closed twice', () => {
    launcher.open({ visibleFiles: [a], file: a });
    launcher.close();
    expect(() => launcher.close()).not.toThrow();
  });
});
