import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { provideSatoriIllustrations } from '@hylandsoftware/satori-ui/illustration';
import { provideSatori } from '@hylandsoftware/satori-ui/providers';
import { provideTranslateService } from '@ngx-translate/core';

import { NxsSatoriEmptyStateComponent } from './satori-empty-state.component';

/**
 * The component on its own. Which implementation the ID resolves to, and the live-region parity
 * with Material, are asserted in `provide-nxs-satori-components.spec.ts`. These are the things that
 * spec cannot reach: an input **changing** after the first render, and the host's own attributes.
 */
describe('NxsSatoriEmptyStateComponent', () => {
  let fixture: ComponentFixture<NxsSatoriEmptyStateComponent>;

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function render(inputs: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NxsSatoriEmptyStateComponent],
      providers: [provideZonelessChangeDetection(), provideSatori(), provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(NxsSatoriEmptyStateComponent);
  });

  // The design decision, asserted rather than only written down: Satori's own element is the live
  // region, so a second one here would announce the same text twice.
  it('leaves the live region to sat-empty-state and adds none of its own', () => {
    render({ heading: 'No documents here' });
    // `componentRef.location` is the wrapper's own element, rather than the fixture's root, so this
    // reads the role the wrapper itself carries.
    // TestBed builds a root `div` and applies the host bindings to it, so the class identifies it
    // rather than the tag name — and `role` would be on it too if the wrapper declared one.
    const wrapper = fixture.componentRef.location.nativeElement as HTMLElement;
    expect(wrapper.classList).toContain('nxs-satori-empty-state');
    expect(wrapper.getAttribute('role')).toBeNull();
    expect(wrapper.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(wrapper.querySelector('sat-empty-state')?.getAttribute('role')).toBe('status');
  });

  it('moves the heading to a new level without leaving the old one behind', () => {
    render({ heading: 'No results', headingLevel: 2 });
    expect(host().querySelector('h2[satEmptyStateHeadline]')).not.toBeNull();
    render({ headingLevel: 4 });
    expect(host().querySelector('h2[satEmptyStateHeadline]')).toBeNull();
    expect(host().querySelector('h4[satEmptyStateHeadline]')?.textContent?.trim()).toBe(
      'No results',
    );
  });

  it('names the illustration in place of the icon (loading it is the describe below)', () => {
    render({ heading: 'Empty', icon: 'bookmark', illustration: 'add-bookmark' });

    expect(host().querySelector('sat-illustration[satEmptyStateIllustration]')).not.toBeNull();
    expect(host().querySelector('mat-icon')).toBeNull();
  });

  it('draws the icon when no illustration is named', () => {
    render({ heading: 'Empty', icon: 'bookmark' });

    expect(host().querySelector('sat-illustration')).toBeNull();
    expect(host().querySelector('mat-icon')).not.toBeNull();
  });

  it('follows a changed heading, not the first one', () => {
    render({ heading: 'No results' });
    render({ heading: 'No matching documents' });
    expect(host().querySelector('[satEmptyStateHeadline]')?.textContent?.trim()).toBe(
      'No matching documents',
    );
  });

  it('adds and removes the description as the message comes and goes', () => {
    render({ heading: 'No results' });
    expect(host().querySelector('[satEmptyStateDescription]')).toBeNull();
    render({ message: 'Try a different filter.' });
    expect(host().querySelector('[satEmptyStateDescription]')?.textContent?.trim()).toBe(
      'Try a different filter.',
    );
    render({ message: '' });
    expect(host().querySelector('[satEmptyStateDescription]')).toBeNull();
  });

  it('adds and removes the illustration as the icon comes and goes', () => {
    render({ heading: 'No results' });
    expect(host().querySelector('[satEmptyStateIllustration]')).toBeNull();
    render({ icon: 'search_off' });
    expect(host().querySelector('[satEmptyStateIllustration]')).not.toBeNull();
    render({ icon: '' });
    expect(host().querySelector('[satEmptyStateIllustration]')).toBeNull();
  });

  // Matching the Material implementation, which renders on truthiness. Trimming would be the better
  // behaviour, and is deliberately not introduced on one side only — see the component's comment.
  it('renders a whitespace-only message as the Material implementation does: an empty line', () => {
    render({ heading: 'No results', message: '   ' });
    expect(host().querySelector('[satEmptyStateDescription]')).not.toBeNull();
  });

  it('renders the action slot even with nothing in it, so a host can project later', () => {
    render({ heading: 'No results' });
    expect(host().querySelector('[satEmptyStateAction]')).not.toBeNull();
  });
});

/**
 * Whether the illustration is drawn depends on loading it, so these run on the real registry:
 * `test-setup.ts` installs `MatIconTestingModule`, whose fake answers every name with an empty SVG.
 */
describe('NxsSatoriEmptyStateComponent loading its illustration', () => {
  let fixture: ComponentFixture<NxsSatoriEmptyStateComponent>;
  let http: HttpTestingController;
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    TestBed.tick();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function setUp(illustrations: boolean): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [NxsSatoriEmptyStateComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideSatori(),
        provideTranslateService(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatIconRegistry, useClass: MatIconRegistry },
        illustrations ? provideSatoriIllustrations() : [],
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NxsSatoriEmptyStateComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('heading', 'Empty');
    // An icon the registry already holds, so the fallback has something to draw without a request.
    TestBed.inject(MatIconRegistry).addSvgIconLiteral(
      'bookmark',
      TestBed.inject(DomSanitizer).bypassSecurityTrustHtml(SVG),
    );
    fixture.componentRef.setInput('icon', 'bookmark');
    fixture.componentRef.setInput('illustration', 'add-bookmark');
    fixture.detectChanges();
    TestBed.tick();
    // `provideSatori()` loads its icon sprite; it is not what these tests are about.
    http.expectOne('satori-icons/satori-icons.svg').flush(SVG);
  }

  afterEach(() => http.verify());

  // `provideNxsSatoriIllustrations()` not given: `sat-illustration` would draw an empty box.
  it('draws the icon when no resolver knows the illustration', async () => {
    await setUp(false);
    await settle();

    expect(host().querySelector('sat-illustration')).toBeNull();
    expect(host().querySelector('mat-icon[satEmptyStateIllustration]')).not.toBeNull();
  });

  it('draws the Satori illustration in place of the icon, with one request for the SVG', async () => {
    await setUp(true);
    // One request: the wrapper's check and `sat-illustration` share the registry's fetch.
    http.expectOne('satori-svg/add-bookmark.svg').flush(SVG);
    await settle();

    expect(host().querySelector('sat-illustration[satEmptyStateIllustration] svg')).not.toBeNull();
    expect(host().querySelector('mat-icon')).toBeNull();
  });

  it('keeps the illustration in place while the SVG loads, not the icon', async () => {
    await setUp(true);
    expect(host().querySelector('sat-illustration[satEmptyStateIllustration]')).not.toBeNull();
    expect(host().querySelector('mat-icon')).toBeNull();
    http.expectOne('satori-svg/add-bookmark.svg').flush(SVG);
    await settle();
  });

  // The resolver given, but the package's SVGs not copied to `satori-svg/`.
  it('draws the icon when the SVG is not where the resolver looks', async () => {
    await setUp(true);
    http
      .expectOne('satori-svg/add-bookmark.svg')
      .flush('Not found', { status: 404, statusText: 'Not Found' });
    await settle();

    expect(host().querySelector('sat-illustration')).toBeNull();
    expect(host().querySelector('mat-icon[satEmptyStateIllustration]')).not.toBeNull();
  });
});
