import { TestBed } from '@angular/core/testing';
import { MatIconRegistry } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { APP_ICONS, registerAppIcons } from './register-app-icons';

describe('registerAppIcons', () => {
  it('registers folder_user with the person glyph and currentColor intact after sanitising', async () => {
    TestBed.runInInjectionContext(() => registerAppIcons());
    const svg = await firstValueFrom(
      TestBed.inject(MatIconRegistry).getNamedSvgIcon('folder_user'),
    );
    expect(Array.from(svg.querySelectorAll('path'))).toHaveSize(3);
    expect(svg.innerHTML).toContain('M12 14C12.55');
    expect(svg.innerHTML).toContain('currentColor');
  });

  it('registers the prototype Tasks and Expired Records glyphs', async () => {
    TestBed.runInInjectionContext(() => registerAppIcons());
    const registry = TestBed.inject(MatIconRegistry);
    const checklist = await firstValueFrom(registry.getNamedSvgIcon('checklist'));
    const hourglass = await firstValueFrom(registry.getNamedSvgIcon('hourglass_bottom'));
    expect(checklist.innerHTML).toContain('M22 7.53503H13');
    expect(hourglass.innerHTML).toContain('M18 22L17.99 16');
    expect(checklist.getAttribute('fill')).toBe('currentColor');
    expect(hourglass.getAttribute('fill')).toBe('currentColor');
  });

  it('keeps every registered icon free of script and event handlers', () => {
    for (const markup of Object.values(APP_ICONS)) {
      expect(markup).not.toMatch(/<script|\son\w+=/i);
    }
  });
});
