import { PACKAGED_ADMIN_PAGES } from '@nuxeo/satori-platform/extensions';

import {
  adminHeaderPage,
  adminUrlIsPageItself,
  adminLayout,
  adminRailAction,
  adminRailOwnership,
  adminWidthBand,
} from './admin-layout';

describe('adminWidthBand', () => {
  it('puts each band edge on the side the guide gives it', () => {
    expect(adminWidthBand(1400)).toBe('wide');
    expect(adminWidthBand(1101)).toBe('wide');
    expect(adminWidthBand(1100)).toBe('mid');
    expect(adminWidthBand(901)).toBe('mid');
    expect(adminWidthBand(900)).toBe('medium');
    expect(adminWidthBand(721)).toBe('medium');
    expect(adminWidthBand(720)).toBe('narrow');
    expect(adminWidthBand(390)).toBe('narrow');
  });
});

describe('adminLayout', () => {
  const base = { inAdministration: true, pageCount: 6, navCollapsed: true } as const;

  it('shows nothing outside Administration, or with no page to list', () => {
    expect(adminLayout({ ...base, band: 'wide', inAdministration: false })).toEqual({
      column: false,
      compactColumn: false,
      select: false,
    });
    expect(adminLayout({ ...base, band: 'wide', pageCount: 0 }).column).toBeFalse();
    expect(adminLayout({ ...base, band: 'narrow', pageCount: 0 }).select).toBeFalse();
  });

  it('shows the full-width column over 1100px, whatever the nav', () => {
    for (const navCollapsed of [true, false]) {
      expect(adminLayout({ ...base, band: 'wide', navCollapsed })).toEqual({
        column: true,
        compactColumn: false,
        select: false,
      });
    }
  });

  it('between 721 and 900px shows the full-width column beside a collapsed nav', () => {
    expect(adminLayout({ ...base, band: 'medium', navCollapsed: true })).toEqual({
      column: true,
      compactColumn: false,
      select: false,
    });
  });

  it('between 721 and 900px swaps the column for the select when the docked nav is expanded', () => {
    // D1 keeps the nav docked down to 676px, so the column beside it left the page about 280px.
    expect(adminLayout({ ...base, band: 'medium', navCollapsed: false })).toEqual({
      column: false,
      compactColumn: false,
      select: true,
    });
  });

  it('between 901 and 1100px shows the 208px column beside the rail', () => {
    expect(adminLayout({ ...base, band: 'mid', navCollapsed: true })).toEqual({
      column: true,
      compactColumn: true,
      select: false,
    });
  });

  it('between 901 and 1100px swaps the column for the select when the nav is expanded', () => {
    expect(adminLayout({ ...base, band: 'mid', navCollapsed: false })).toEqual({
      column: false,
      compactColumn: false,
      select: true,
    });
  });

  it('shows the select at 720px and under', () => {
    expect(adminLayout({ ...base, band: 'narrow' })).toEqual({
      column: false,
      compactColumn: false,
      select: true,
    });
  });
});

describe('adminRailAction', () => {
  const entering = {
    inAdministration: true,
    band: 'mid',
    autoCollapsed: false,
    wantedRail: false,
  } as const;
  const inside = { ...entering, wantedRail: true } as const;

  it('collapses an expanded nav on entering Administration between 901 and 1100px', () => {
    expect(adminRailAction({ ...entering, navCollapsed: false })).toBe('collapse');
  });

  it('collapses an expanded nav on narrowing into 901 to 1100px while on Administration', () => {
    expect(
      adminRailAction({ ...entering, navCollapsed: false, band: 'mid', wantedRail: false }),
    ).toBe('collapse');
  });

  it('does nothing on entering when the nav is already a rail', () => {
    expect(adminRailAction({ ...entering, navCollapsed: true })).toBe('none');
  });

  it('leaves alone a nav the user expands while there, so the select can replace the column', () => {
    // The regression the evidence caught: a nav that was already a rail on entering, then expanded
    // by the user, was collapsed again at once.
    expect(adminRailAction({ ...inside, navCollapsed: false, autoCollapsed: false })).toBe('none');
    expect(adminRailAction({ ...inside, navCollapsed: false, autoCollapsed: true })).toBe('none');
  });

  it('restores its own collapse on leaving Administration, or on widening past 1100px', () => {
    for (const state of [
      { inAdministration: false, band: 'mid' },
      { inAdministration: false, band: 'medium' },
      { inAdministration: true, band: 'wide' },
    ] as const) {
      expect(
        adminRailAction({ ...state, navCollapsed: true, autoCollapsed: true, wantedRail: true }),
      ).toBe('restore');
    }
  });

  it('never restores on narrowing out of the band, and keeps its claim for later', () => {
    // At 721 to 900px the nav would dock expanded beside the column; at 720px and under the same
    // state opens the mobile overlay over the page.
    for (const band of ['medium', 'narrow'] as const) {
      expect(
        adminRailAction({
          inAdministration: true,
          band,
          navCollapsed: true,
          autoCollapsed: true,
          wantedRail: true,
        }),
      ).toBe('none');
    }
    expect(
      adminRailAction({
        inAdministration: false,
        band: 'narrow',
        navCollapsed: true,
        autoCollapsed: true,
        wantedRail: false,
      }),
    ).toBe('none');
    // Narrowed to 850px, then widened past 1100px: the claim kept is honoured then.
    expect(
      adminRailAction({
        inAdministration: true,
        band: 'wide',
        navCollapsed: true,
        autoCollapsed: true,
        wantedRail: false,
      }),
    ).toBe('restore');
  });

  it('never restores a collapse that was not its own', () => {
    expect(
      adminRailAction({
        inAdministration: false,
        band: 'mid',
        navCollapsed: true,
        autoCollapsed: false,
        wantedRail: true,
      }),
    ).toBe('none');
  });

  it('does nothing anywhere else', () => {
    for (const band of ['wide', 'medium', 'narrow'] as const) {
      for (const navCollapsed of [true, false]) {
        expect(
          adminRailAction({
            inAdministration: true,
            band,
            navCollapsed,
            autoCollapsed: false,
            wantedRail: false,
          }),
        ).toBe('none');
      }
    }
  });
});

describe('adminRailOwnership', () => {
  it('keeps the shell’s collapse while the nav stays collapsed', () => {
    expect(adminRailOwnership(true, true)).toBeTrue();
  });

  it('gives the collapse up once the nav is expanded, so the user’s next collapse is theirs', () => {
    // Review of PR 894: auto-collapse at 1000px, expand, collapse again, widen past 1100px. The
    // user's collapse must stand.
    let owned = true;
    owned = adminRailOwnership(owned, false); // the user expands
    owned = adminRailOwnership(owned, true); // and collapses again
    expect(owned).toBeFalse();
    expect(
      adminRailAction({
        inAdministration: true,
        band: 'wide',
        navCollapsed: true,
        autoCollapsed: owned,
        wantedRail: true,
      }),
    ).toBe('none');
  });

  it('never claims a collapse it did not make', () => {
    expect(adminRailOwnership(false, true)).toBeFalse();
    expect(adminRailOwnership(false, false)).toBeFalse();
  });
});

describe('adminHeaderPage', () => {
  const withoutAudit = PACKAGED_ADMIN_PAGES.filter((page) => page.id !== 'app.admin.audit');

  it('names a page a manifest hid, when its route still opens', () => {
    // Hiding Audit removes it from the column and the select; its own heading is gone, so the
    // header is the only thing left to say which page this is.
    expect(adminHeaderPage(withoutAudit, PACKAGED_ADMIN_PAGES, '/administration/audit')?.id).toBe(
      'app.admin.audit',
    );
  });

  it('prefers the listed page, so a manifest relabel shows in the header', () => {
    const relabelled = PACKAGED_ADMIN_PAGES.map((page) =>
      page.id === 'app.admin.audit' ? { ...page, label: 'Activity log' } : page,
    );
    expect(adminHeaderPage(relabelled, PACKAGED_ADMIN_PAGES, '/administration/audit')?.label).toBe(
      'Activity log',
    );
  });

  it("names a customer's replacement over the packaged page it replaced", () => {
    const replaced = PACKAGED_ADMIN_PAGES.map((page) =>
      page.id === 'app.admin.audit' ? { ...page, label: 'Activity log' } : page,
    );
    expect(adminHeaderPage(withoutAudit, replaced, '/administration/audit')?.label).toBe(
      'Activity log',
    );
  });

  it('still names the packaged page on its route when a replacement moved the page elsewhere', () => {
    const moved = PACKAGED_ADMIN_PAGES.map((page) =>
      page.id === 'app.admin.audit' ? { ...page, path: '/administration/audit-log' } : page,
    );
    const listed = moved.filter((page) => page.id !== 'app.admin.audit');
    expect(adminHeaderPage(listed, moved, '/administration/audit')?.label).toBe('Audit');
  });

  it('names a hidden page nested under a listed one, not its listed parent', () => {
    const exportPage = {
      id: 'acme.admin.export',
      label: 'Export',
      path: '/administration/audit/export',
    };
    expect(
      adminHeaderPage(
        PACKAGED_ADMIN_PAGES,
        [...PACKAGED_ADMIN_PAGES, exportPage],
        '/administration/audit/export',
      )?.label,
    ).toBe('Export');
    // Beneath the nested page, it still owns the URL; beside it, Audit does.
    expect(
      adminHeaderPage(
        PACKAGED_ADMIN_PAGES,
        [...PACKAGED_ADMIN_PAGES, exportPage],
        '/administration/audit/other',
      )?.label,
    ).toBe('Audit');
  });

  it('names nothing on a URL no page owns', () => {
    expect(
      adminHeaderPage(withoutAudit, PACKAGED_ADMIN_PAGES, '/administration/nowhere'),
    ).toBeNull();
  });
});

describe('adminUrlIsPageItself', () => {
  const audit = PACKAGED_ADMIN_PAGES.find((page) => page.id === 'app.admin.audit') ?? null;
  const usersGroups =
    PACKAGED_ADMIN_PAGES.find((page) => page.id === 'app.admin.usersGroups') ?? null;

  it('is the page itself on its own path, with or without a query or fragment', () => {
    expect(adminUrlIsPageItself(audit, '/administration/audit')).toBeTrue();
    expect(adminUrlIsPageItself(audit, '/administration/audit#top')).toBeTrue();
    expect(adminUrlIsPageItself(audit, '/administration/audit?x=1')).toBeTrue();
  });

  it('is not the page itself on a page beneath it, or with no page', () => {
    expect(adminUrlIsPageItself(usersGroups, '/administration/users-groups/user/jdoe')).toBeFalse();
    expect(adminUrlIsPageItself(null, '/administration/audit')).toBeFalse();
  });
});
