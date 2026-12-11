import { Component, inject, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { NxsViewerComponent } from './viewer.component';
import { NxsViewerLauncher, provideNxsViewerLauncher } from './viewer-launcher.service';

/** A page hosting the viewer as an app does: rendered while the launcher has a session. */
@Component({
  standalone: true,
  imports: [NxsViewerComponent],
  template: `
    <button class="opener">Open</button>
    @if (launcher.session()) {
      <nxs-viewer (closed)="launcher.close()" />
    }
  `,
})
class ViewerPageComponent {
  readonly launcher = inject(NxsViewerLauncher);
}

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

  /** Closes, then lets the render that removes the viewer run, which puts focus back. */
  const close = (): void => {
    launcher.close();
    TestBed.tick();
  };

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
    close();
    expect(document.activeElement).toBe(row);
    expect(launcher.isOpen()).toBe(false);
  });

  it('passes over an eye button that is on the page but disabled', () => {
    const eye = button();
    const row = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye, row] });
    eye.disabled = true;
    close();
    expect(document.activeElement).toBe(row);
  });

  it('puts focus back where it was when no return target is left', () => {
    const opener = button();
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [null] });
    (document.activeElement as HTMLElement).blur();
    close();
    expect(document.activeElement).toBe(opener);
  });

  it('does nothing when closed twice', () => {
    launcher.open({ visibleFiles: [a], file: a });
    close();
    expect(() => close()).not.toThrow();
  });

  it('puts focus back only once the viewer is gone and the page behind is exposed again', async () => {
    const fixture = TestBed.createComponent(ViewerPageComponent);
    const page = fixture.nativeElement as HTMLElement;
    const opener = page.querySelector<HTMLButtonElement>('.opener')!;
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a });
    await fixture.whenStable();
    expect(page.querySelector('nxs-viewer')).not.toBeNull();
    expect(opener.getAttribute('aria-hidden')).toBe('true');

    // What the page looked like at the moment focus came back.
    let seen: { hidden: boolean; viewer: boolean } | null = null;
    opener.addEventListener('focus', () => {
      seen = {
        hidden: !!opener.closest('[aria-hidden="true"]'),
        viewer: !!page.querySelector('nxs-viewer'),
      };
    });
    launcher.close();
    await fixture.whenStable();
    expect(document.activeElement).toBe(opener);
    expect(seen).toEqual({ hidden: false, viewer: false });
  });
});
