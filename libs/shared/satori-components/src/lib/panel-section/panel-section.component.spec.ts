import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import type { NxsHeadingLevel } from '../heading-level';
import { NxsPanelSectionComponent } from './panel-section.component';

@Component({
  standalone: true,
  imports: [NxsPanelSectionComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-panel-section [heading]="heading()" [headingLevel]="level()" [(expanded)]="open">
      <p class="body">General info rows</p>
    </nxs-panel-section>
  `,
})
class HostComponent {
  readonly heading = signal('General info');
  readonly level = signal<NxsHeadingLevel>(4);
  readonly open = signal(false);
}

describe('NxsPanelSectionComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (): HTMLButtonElement =>
    el().querySelector('.nxs-panel-section__button') as HTMLButtonElement;
  const body = (): HTMLElement => el().querySelector('.nxs-panel-section__body') as HTMLElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it('puts a disclosure button named by the heading inside a native heading', () => {
    const heading = el().querySelector('h4.nxs-panel-section__heading');
    expect(heading).not.toBeNull();
    expect(heading?.contains(button())).toBe(true);
    expect(button().textContent?.trim()).toBe('General info');
    expect(button().type).toBe('button');
  });

  it('starts closed: the body is hidden and the button says so', () => {
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(body().hidden).toBe(true);
    expect(button().getAttribute('aria-controls')).toBe(body().id);
  });

  it('opens and closes on click and writes the state back', async () => {
    button().click();
    await render();
    expect(host.open()).toBe(true);
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(body().hidden).toBe(false);
    expect(el().querySelector('nxs-panel-section')?.classList).toContain(
      'nxs-panel-section--expanded',
    );
    button().click();
    await render();
    expect(host.open()).toBe(false);
    expect(body().hidden).toBe(true);
  });

  it('follows the host when it opens the section', async () => {
    host.open.set(true);
    await render();
    expect(body().hidden).toBe(false);
    expect(body().querySelector('.body')?.textContent).toBe('General info rows');
  });

  it('adds no landmark of its own: a panel can open eight sections at once', () => {
    expect(body().getAttribute('role')).toBeNull();
    expect(body().hasAttribute('aria-labelledby')).toBe(false);
    expect(button().getAttribute('aria-controls')).toBe(body().id);
  });

  it.each([1, 2, 3, 5, 6] as const)('renders an h%i at that heading level', async (level) => {
    host.level.set(level);
    await render();
    expect(el().querySelector(`h${level}`)?.contains(button())).toBe(true);
  });

  it('gives each section its own IDs', async () => {
    const other = TestBed.createComponent(NxsPanelSectionComponent);
    other.componentRef.setInput('heading', 'Tags');
    other.detectChanges();
    const otherButton = (other.nativeElement as HTMLElement).querySelector('button');
    expect(otherButton?.id).not.toBe(button().id);
  });
});
