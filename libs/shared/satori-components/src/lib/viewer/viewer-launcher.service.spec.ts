import {
  ChangeDetectionStrategy,
  Component,
  inject,
  provideZonelessChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { NxsViewerComponent } from './viewer.component';
import { NxsViewerLauncher, provideNxsViewerLauncher } from './viewer-launcher.service';

/** A page hosting the real viewer as an app does: rendered while the launcher has a session. */
@Component({
  standalone: true,
  imports: [NxsViewerComponent],
  template: `
    <button class="opener">Open</button>
    @if (launcher.session()) {
      <nxs-viewer (closed)="launcher.close($event)" />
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

/** A page with an eye button the open viewer disables, and the viewer's stand-in. */
@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="eye" [disabled]="launcher.isOpen()">Preview</button>
    @if (launcher.session(); as session) {
      <div class="viewer" tabindex="-1">Viewer {{ session.id }}</div>
    }
  `,
})
class PageComponent {
  readonly launcher = inject(NxsViewerLauncher);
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
    expect(session).toEqual({ id: 1, files: [a, b], index: 1 });
    expect(launcher.session()).toEqual({ id: 1, files: [a, b], index: 1 });
    expect(launcher.isOpen()).toBe(true);
  });

  it('carries the page a link asks for to the session, and none when it asks for none (NXSAT-936)', () => {
    expect(launcher.open({ visibleFiles: [a, b], file: b, page: 5 })).toEqual({
      id: 1,
      files: [a, b],
      index: 1,
      page: 5,
    });
    // Load-bearing: the old session had no page for the host to open the file at.
    expect(launcher.session()?.page).toBe(5);
    launcher.open({ visibleFiles: [a, b], file: a });
    expect(launcher.session()).toEqual({ id: 2, files: [a, b], index: 0 });
  });

  it('puts focus back on the first return target still on the page', () => {
    const eye = button();
    const row = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye, row] });
    eye.remove();
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(row);
    expect(launcher.isOpen()).toBe(false);
  });

  it('passes over an eye button that is on the page but disabled', () => {
    const eye = button();
    const row = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye, row] });
    eye.disabled = true;
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(row);
  });

  it('puts focus back where it was when no return target is left', () => {
    const opener = button();
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [null] });
    (document.activeElement as HTMLElement).blur();
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(opener);
  });

  it('gives each opening a new id, the same file at the same index included', () => {
    const first = launcher.open({ visibleFiles: [a], file: a });
    const second = launcher.open({ visibleFiles: [a], file: a });
    expect(second.index).toBe(first.index);
    expect(second.id).not.toBe(first.id);
    expect(launcher.session()?.id).toBe(second.id);
  });

  it('counts every opening, and a close does not take one back', () => {
    expect(launcher.openings).toBe(0);
    launcher.open({ visibleFiles: [a], file: a });
    launcher.open({ visibleFiles: [b], file: b });
    expect(launcher.openings).toBe(2);
    launcher.close();
    expect(launcher.session()).toBeNull();
    expect(launcher.openings).toBe(2);
  });

  it('opened over an open viewer, still puts focus back on the first opener', () => {
    const opener = button();
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a });
    // A citation inside the viewer opens another file: focus is inside the viewer, which goes.
    const insideViewer = button();
    insideViewer.focus();
    launcher.open({ visibleFiles: [b], file: b });
    insideViewer.remove();
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(opener);
  });

  it('puts focus back once the viewer has gone, on an eye button the open viewer disabled', async () => {
    const fixture = TestBed.createComponent(PageComponent);
    await fixture.whenStable();
    const eye = (fixture.nativeElement as HTMLElement).querySelector('.eye') as HTMLButtonElement;
    document.body.appendChild(fixture.nativeElement);
    eye.focus();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye] });
    await fixture.whenStable();
    expect(eye.disabled).toBe(true);
    ((fixture.nativeElement as HTMLElement).querySelector('.viewer') as HTMLElement).focus();
    launcher.close();
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('.viewer')).toBeNull();
    expect(eye.disabled).toBe(false);
    expect(document.activeElement).toBe(eye);
    fixture.destroy();
  });

  it('reopened before the closed viewer has gone, keeps the closed session’s opener', () => {
    const opener = button();
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a });
    // Focus is inside the viewer, which is still on the page, when it closes and opens again.
    const insideViewer = button();
    insideViewer.focus();
    launcher.close();
    launcher.open({ visibleFiles: [b], file: b });
    TestBed.tick();
    insideViewer.remove();
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(opener);
  });

  it('does not put focus back when another viewer opens before the first has gone', () => {
    const eye = button();
    const elsewhere = button();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [eye] });
    launcher.close();
    elsewhere.focus();
    launcher.open({ visibleFiles: [b], file: b });
    TestBed.tick();
    expect(document.activeElement).toBe(elsewhere);
    expect(launcher.isOpen()).toBe(true);
  });

  it('leaves a session open when the close names the session before it', () => {
    const first = launcher.open({ visibleFiles: [a], file: a });
    const second = launcher.open({ visibleFiles: [b], file: b });
    // The first session's close, late: it waited for full screen to end.
    launcher.close(first.id);
    expect(launcher.session()?.id).toBe(second.id);
    launcher.close(second.id);
    expect(launcher.isOpen()).toBe(false);
    // Without an id, or with a viewer's null one, it closes whatever is open.
    launcher.open({ visibleFiles: [a], file: a });
    launcher.close(null);
    expect(launcher.isOpen()).toBe(false);
  });

  it('opened three times, falls back to the first opening’s targets, not the one in between', () => {
    const aTarget = button();
    const bTarget = button();
    aTarget.focus();
    launcher.open({ visibleFiles: [a], file: a, returnFocus: [aTarget] });
    // B replaces A with a target of its own; C replaces B with none. Both targets stay focusable.
    launcher.open({ visibleFiles: [b], file: b, returnFocus: [bTarget] });
    launcher.open({ visibleFiles: [a], file: a });
    launcher.close();
    TestBed.tick();
    expect(document.activeElement).toBe(aTarget);
  });

  it('does nothing when closed twice', () => {
    launcher.open({ visibleFiles: [a], file: a });
    launcher.close();
    expect(() => launcher.close()).not.toThrow();
  });

  it('puts focus back only once the viewer is gone and the page behind is exposed again', async () => {
    const fixture = TestBed.createComponent(ViewerPageComponent);
    const page = fixture.nativeElement as HTMLElement;
    document.body.appendChild(page);
    const opener = page.querySelector<HTMLButtonElement>('.opener') as HTMLButtonElement;
    opener.focus();
    launcher.open({ visibleFiles: [a], file: a });
    await fixture.whenStable();
    expect(page.querySelector('nxs-viewer')).not.toBeNull();
    expect(opener.closest('[aria-hidden="true"]')).not.toBeNull();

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
    fixture.destroy();
  });
});
