import { AdministrationShellComponent, administrationRoutes } from './index';

describe('administration public API', () => {
  it('exports routes rooted at the public administration shell', () => {
    expect(administrationRoutes).toHaveLength(1);
    expect(administrationRoutes[0].path).toBe('');
    expect(administrationRoutes[0].component).toBe(AdministrationShellComponent);
  });

  it('keeps a landing route for the bare path, chosen from the listed admin pages', () => {
    const landing = administrationRoutes[0].children?.find((route) => route.path === '');
    expect(landing?.pathMatch).toBe('full');
    expect(landing?.redirectTo).toBeUndefined();
    expect(landing?.canActivate).toHaveLength(1);
  });
});
