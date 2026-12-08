import { Injectable, signal, type TemplateRef } from '@angular/core';

/**
 * Lets a page put its own title in the app header, in place of the section name the header shows
 * by default: the collection page puts the collection's name there, between a back arrow and a
 * pencil, as the design prototype does.
 *
 * The page hands over a template and takes it back when it goes. The header draws the template in
 * the page's own context, so what it binds to keeps updating, and falls back to the section name
 * whenever there is none.
 */
@Injectable({ providedIn: 'root' })
export class PageHeaderService {
  private readonly current = signal<TemplateRef<unknown> | null>(null);

  /** The template to show in the header's title, or `null` for the section's name. */
  readonly template = this.current.asReadonly();

  /** Shows `template` in the header's title. */
  show(template: TemplateRef<unknown>): void {
    this.current.set(template);
  }

  /**
   * Takes `template` back out. Only the template that is showing is removed, so a page that is
   * leaving cannot clear the title of the page that has already replaced it.
   */
  clear(template: TemplateRef<unknown>): void {
    if (this.current() === template) this.current.set(null);
  }
}
