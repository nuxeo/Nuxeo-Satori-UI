import { inject } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { renderTrustedHtml } from '@nuxeo/satori-platform/nuxeo-client';

/**
 * Icons the design asks for that Satori's icon set does not ship (`folder_user`, `checklist`, `hourglass_bottom`).
 *
 * `folder_user` is the folder-with-a-person glyph the UX prototype uses for "User's Configurable
 * View". The design guide's `decisions-and-gaps.md` records it as composed from the Satori folder
 * outline plus the Satori person glyph, because no Satori "folder with user" icon exists. Registered
 * under the same name the prototype uses so a manifest can refer to it as `folder_user`.
 *
 * The SVG uses `currentColor` only, so it follows the nav item's colour in every theme.
 */
export const APP_ICONS: Readonly<Record<string, string>> = {
  folder_user: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M20.03 6.99108L11.59 6.96108L10.19 4.88008C9.82 4.33008 9.21 4.00008 8.55 4.00008H4.01C2.91 3.99008 2.02 4.88008 2.02 5.99108L2 12.8281C2 12.9651 2.004 13.2081 2.004 13.2991L2 17.9861C2 19.0961 2.89 19.9991 3.98 19.9991H20.01C21.1 19.9991 22 19.1091 22 17.9981V12.9631H22.01V8.99108C22.01 7.89008 21.13 7.00008 20.03 7.00008V6.99108ZM4 6.00108H8.55L9.95 8.08208C10.32 8.63208 10.93 8.96208 11.59 8.96208L20.03 8.99208V17.9891H4Z" fill="currentColor"/><g transform="translate(12 13.5) scale(0.8) translate(-12 -14)" fill="currentColor"><path d="M12 14C12.55 14 13.0208 13.8042 13.4125 13.4125C13.8042 13.0208 14 12.55 14 12C14 11.45 13.8042 10.9792 13.4125 10.5875C13.0208 10.1958 12.55 10 12 10C11.45 10 10.9792 10.1958 10.5875 10.5875C10.1958 10.9792 10 11.45 10 12C10 12.55 10.1958 13.0208 10.5875 13.4125C10.9792 13.8042 11.45 14 12 14Z"/><path d="M8 18H16V17.425C16 17.025 15.8917 16.6583 15.675 16.325C15.4583 15.9917 15.1583 15.7417 14.775 15.575C14.3417 15.3917 13.8958 15.25 13.4375 15.15C12.9792 15.05 12.5 15 12 15C11.5 15 11.0208 15.05 10.5625 15.15C10.1042 15.25 9.65833 15.3917 9.225 15.575C8.84167 15.7417 8.54167 15.9917 8.325 16.325C8.10833 16.6583 8 17.025 8 17.425V18Z"/></g></svg>`,
  // Prototype glyphs for Tasks and Expired Records; Satori has no checklist or hourglass icon.
  checklist: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M22 7.53503H13V9.53503H22V7.53503ZM22 15.535H13V17.535H22V15.535ZM5.54 11.535L2 7.99503L3.41 6.58503L5.53 8.70503L9.77 4.46503L11.18 5.87503L5.54 11.535ZM5.54 19.535L2 15.995L3.41 14.585L5.53 16.705L9.77 12.465L11.18 13.875L5.54 19.535Z"/></svg>`,
  hourglass_bottom: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M18 22L17.99 16L14 12L17.99 7.99L18 2H6V8L10 12L6 15.99V22H18ZM8 7.5V4H16V7.5L12 11.5L8 7.5Z"/></svg>`,
};

/** Registers {@link APP_ICONS} with Angular Material, before the first screen renders. */
export function registerAppIcons(): void {
  const registry = inject(MatIconRegistry);
  const sanitizer = inject(DomSanitizer);
  for (const [name, svg] of Object.entries(APP_ICONS)) {
    // Through the audited helper (DOMPurify first), not a bare bypass: the sanitizer gate budgets bypass calls.
    registry.addSvgIconLiteral(name, renderTrustedHtml(sanitizer, svg));
  }
}
