import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { PACKAGED_ADMIN_PAGES } from '@nuxeo/satori-platform/extensions';

import { AdminPageSelectComponent } from './admin-page-select.component';

@Component({ standalone: true, template: '' })
class BlankPage {}

/**
 * Analytics refuses, as `fullAdministratorGuard` does for a power user, by sending the user back
 * to Users & Groups. Audit opens.
 */
async function render() {
  TestBed.configureTestingModule({
    imports: [AdminPageSelectComponent, testTranslateModule()],
    providers: [
      provideNoopAnimations(),
      provideRouter([
        { path: 'administration/users-groups', component: BlankPage },
        { path: 'administration/audit', component: BlankPage },
        {
          path: 'administration/analytics',
          component: BlankPage,
          canActivate: [() => inject(Router).createUrlTree(['/administration/users-groups'])],
        },
      ]),
    ],
  });
  await TestBed.inject(Router).navigateByUrl('/administration/users-groups');
  const fixture = TestBed.createComponent(AdminPageSelectComponent);
  fixture.componentRef.setInput('pages', PACKAGED_ADMIN_PAGES);
  fixture.componentRef.setInput('currentId', 'app.admin.usersGroups');
  fixture.detectChanges();
  await fixture.whenStable();
  const select = fixture.debugElement.query(By.directive(MatSelect)).componentInstance as MatSelect;
  /** As the user picking an option: the select shows it, then `selectionChange` calls `open`. */
  const choose = async (id: string) => {
    select.value = id;
    fixture.componentInstance['open'](id);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  return { select, choose, router: TestBed.inject(Router) };
}

describe('AdminPageSelectComponent', () => {
  it('shows the page on screen again when a guard refuses the one chosen', async () => {
    const { select, choose, router } = await render();
    await choose('app.admin.analytics');
    expect(router.url).toBe('/administration/users-groups');
    expect(select.value).toBe('app.admin.usersGroups');
  });

  it('keeps the chosen page when it opens', async () => {
    const { select, choose, router } = await render();
    await choose('app.admin.audit');
    expect(router.url).toBe('/administration/audit');
    expect(select.value).toBe('app.admin.audit');
  });
});
