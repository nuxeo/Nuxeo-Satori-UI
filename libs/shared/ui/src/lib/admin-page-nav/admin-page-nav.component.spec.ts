import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { PACKAGED_ADMIN_PAGES, type AdminPageDescriptor } from '@nuxeo/satori-platform/extensions';

import { AdminPageNavComponent } from './admin-page-nav.component';

// The real English catalogue, so the landmark name and labels are what a user hears.
async function render(
  currentId: string | null,
  pages: readonly AdminPageDescriptor[] = PACKAGED_ADMIN_PAGES,
) {
  TestBed.configureTestingModule({
    imports: [AdminPageNavComponent, testTranslateModule()],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(AdminPageNavComponent);
  fixture.componentRef.setInput('pages', pages);
  fixture.componentRef.setInput('currentId', currentId);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('AdminPageNavComponent', async () => {
  it('is a navigation landmark named "Administration", with no visible heading', async () => {
    const el = await render(null);
    const nav = el.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Administration');
    expect(el.querySelector('h1, h2, h3, [role="heading"]')).toBeNull();
  });

  it('lists every page it is given, in order, as links to their paths', async () => {
    const links = [...(await render(null)).querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('data-admin-page-id'))).toEqual(
      PACKAGED_ADMIN_PAGES.map((page) => page.id),
    );
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      PACKAGED_ADMIN_PAGES.map((page) => page.path),
    );
  });

  it('shows the catalogue label, and the literal when the key does not resolve', async () => {
    const links = [
      ...(
        await render(null, [
          ...PACKAGED_ADMIN_PAGES,
          {
            id: 'acme.admin.retention',
            labelKey: 'acme.no-such-key',
            label: 'Retention',
            path: '/administration/retention',
          },
        ])
      ).querySelectorAll('a'),
    ];
    const text = (id: string) =>
      links.find((a) => a.dataset['adminPageId'] === id)?.textContent?.trim();
    expect(text('app.admin.usersGroups')).toBe('Users & Groups');
    expect(text('acme.admin.retention')).toBe('Retention');
  });

  it('marks exactly the current page with aria-current="page"', async () => {
    const links = [...(await render('app.admin.vocabularies')).querySelectorAll('a')];
    const current = links.filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.dataset['adminPageId'])).toEqual(['app.admin.vocabularies']);
    expect(current[0].classList).toContain('admin-page-nav__item--current');
  });

  it('marks nothing current on a URL no listed page owns', async () => {
    const links = [...(await render(null)).querySelectorAll('a')];
    expect(links.some((a) => a.hasAttribute('aria-current'))).toBe(false);
  });
});
