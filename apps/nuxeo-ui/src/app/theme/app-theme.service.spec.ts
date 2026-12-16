import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppConfigService, type AppThemeConfig } from '@nuxeo/satori-platform/app-config';

import { AppThemeService } from './app-theme.service';
import { ThemingFeatureFlagService } from './theming-feature-flag.service';

const theme = (id: string, base: string): AppThemeConfig =>
  ({ id, base, label: id, tokens: {} }) as unknown as AppThemeConfig;

describe('AppThemeService colour scheme', () => {
  const active = signal<AppThemeConfig>(theme('nuxeo', 'nuxeo'));
  let service: AppThemeService;

  const flush = async (): Promise<void> => {
    TestBed.tick();
    await Promise.resolve();
  };
  const inlineScheme = (): string =>
    document.documentElement.style.getPropertyValue('color-scheme');

  beforeEach(() => {
    active.set(theme('nuxeo', 'nuxeo'));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AppConfigService,
          useValue: { themes: signal([]), resolveTheme: () => active() },
        },
        { provide: ThemingFeatureFlagService, useValue: { themingEnabled: () => false } },
      ],
    });
    service = TestBed.inject(AppThemeService);
  });

  /** What the service writes on `<html>` besides the colour scheme: the palette and the theme id. */
  const pageTheme = (): [string | null, string | null] => [
    document.documentElement.getAttribute('data-app-theme'),
    document.documentElement.getAttribute('data-app-theme-id'),
  ];
  let found: [string | null, string | null];
  beforeAll(() => (found = pageTheme()));

  afterEach(() => {
    document.documentElement.style.removeProperty('color-scheme');
    // The real service writes the palette on the real `<html>`. Left there, a dark case run
    // last puts every later spec in the dark palette: the header search ring was then measured
    // against the light surface in the dark theme's colour and failed at 1.7:1.
    const [palette, id] = found;
    const root = document.documentElement;
    if (palette === null) root.removeAttribute('data-app-theme');
    else root.setAttribute('data-app-theme', palette);
    if (id === null) root.removeAttribute('data-app-theme-id');
    else root.setAttribute('data-app-theme-id', id);
  });

  afterAll(() => expect(pageTheme()).withContext('the page theme left behind').toEqual(found));

  it('follows the system until a choice is made: nothing is set on the page', async () => {
    await flush();
    expect(service.colorScheme()).toBeNull();
    expect(inlineScheme()).toBe('');
  });

  it('sets the chosen scheme on the page, and clears it when the choice is withdrawn', async () => {
    service.setColorScheme('dark');
    await flush();
    expect(service.colorScheme()).toBe('dark');
    expect(inlineScheme()).toBe('dark');

    service.setColorScheme(null);
    await flush();
    expect(inlineScheme()).toBe('');
  });

  it('can be light as well as dark', async () => {
    service.setColorScheme('light');
    await flush();
    expect(inlineScheme()).toBe('light');
  });

  for (const base of ['dark', 'kawaii', 'light']) {
    it(`does not switch the ${base} palette, which is one scheme`, async () => {
      active.set(theme(base, base));
      service.setColorScheme('dark');
      await flush();
      expect(service.supportsColorScheme()).toBe(false);
      expect(service.colorScheme()).toBeNull();
      expect(inlineScheme()).toBe('');
    });
  }

  it('switches a customer theme built on the nuxeo palette', async () => {
    active.set(theme('acme', 'nuxeo'));
    service.setColorScheme('dark');
    await flush();
    expect(service.supportsColorScheme()).toBe(true);
    expect(inlineScheme()).toBe('dark');
  });
});
