import { Injectable, signal } from '@angular/core';

/**
 * What a list of several pages says about its selection, already translated, for the selection bar
 * to show in place of its plain count (design prototype: "N items selected on this page (Page X
 * of Y)." beside Clear selection). `null` is "say nothing special": the bar shows its own count.
 *
 * It holds the words and nothing else, so a list can publish them without knowing which page, or
 * which bar, shows them. The list clears it when it goes away or the selection is empty.
 */
@Injectable({ providedIn: 'root' })
export class SelectionMessageService {
  readonly message = signal<string | null>(null);
}
