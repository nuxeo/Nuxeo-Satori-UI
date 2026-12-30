import { adminLayout, adminRailAction, adminWidthBand } from './admin-layout';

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

  it('shows the full-width column over 1100px and between 721 and 900px, whatever the nav', () => {
    for (const band of ['wide', 'medium'] as const) {
      for (const navCollapsed of [true, false]) {
        expect(adminLayout({ ...base, band, navCollapsed })).toEqual({
          column: true,
          compactColumn: false,
          select: false,
        });
      }
    }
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

  it('restores its own collapse on leaving Administration, or on leaving the band', () => {
    for (const state of [
      { inAdministration: false, band: 'mid' },
      { inAdministration: true, band: 'wide' },
      { inAdministration: true, band: 'medium' },
    ] as const) {
      expect(
        adminRailAction({ ...state, navCollapsed: true, autoCollapsed: true, wantedRail: true }),
      ).toBe('restore');
    }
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
