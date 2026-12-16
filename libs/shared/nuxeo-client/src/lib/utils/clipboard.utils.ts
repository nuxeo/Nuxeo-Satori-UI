import type { NuxeoDocument } from '../models/document.model';
import { isFolderishDocument } from '../services/document-import.service';
import { parseDocumentSubtypes } from './parse-document-subtypes';

export const CLIPBOARD_STORAGE_KEY = 'nuxeo_clipboard';

/** Client-side clipboard entry (Web UI stores full documents; we persist uid/title/type). */
export interface ClipboardDoc {
  uid: string;
  title: string;
  type?: string;
}

export function readClipboardDocs(): ClipboardDoc[] {
  return readStoredClipboard() ?? [];
}

/**
 * The clipboard as stored, or `null` when storage could not be read (blocked in a restricted
 * browser context): an empty clipboard and an unreadable one are not the same answer.
 */
function readStoredClipboard(): ClipboardDoc[] | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CLIPBOARD_STORAGE_KEY);
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is ClipboardDoc =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as ClipboardDoc).uid === 'string' &&
            typeof (item as ClipboardDoc).title === 'string' &&
            ((item as ClipboardDoc).type === undefined ||
              typeof (item as ClipboardDoc).type === 'string'),
        )
      : [];
  } catch {
    return [];
  }
}

/**
 * Stores the clipboard. Returns whether it was kept: `false` when storage refused it (full, or
 * unavailable in a restricted browser context), the clipboard then staying as it was.
 */
export function writeClipboardDocs(docs: ClipboardDoc[]): boolean {
  try {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(docs));
    return true;
  } catch {
    // Storage can be unavailable in restricted browser contexts and test runners.
    return false;
  }
}

/**
 * Adds documents to the clipboard, skipping any already on it, and tells the clipboard's views
 * (`clipboard-changed` on `window`). Returns how many were added: 0 when every one was there, and
 * `null` when storage refused the write — nothing was added then, and no view is told of a change.
 *
 * The one implementation of Add to Clipboard, so the selection bar, the Browse header and the
 * full-screen viewer add the same way and say the same thing ({@link clipboardAddedMessageKey}).
 */
export function addClipboardDocs(docs: readonly ClipboardDoc[]): number | null {
  const current = readClipboardDocs();
  const existing = new Set(current.map((item) => item.uid));
  const additions: ClipboardDoc[] = [];
  for (const doc of docs) {
    if (existing.has(doc.uid)) continue;
    existing.add(doc.uid);
    additions.push(doc);
  }
  if (!writeClipboardDocs([...current, ...additions])) return null;
  window.dispatchEvent(new Event('clipboard-changed'));
  return additions.length;
}

/**
 * Removes one document from the clipboard, as Undo after Add to Clipboard does, and tells the
 * clipboard's views (`clipboard-changed`). Only that entry goes; the rest stay in their order.
 * Returns `true` when it was removed, `false` when it was not on the clipboard (removed elsewhere
 * since), and `null` when storage could not be read or refused the write: the clipboard then stays
 * as it was, and nothing may claim the file is off it.
 */
export function removeClipboardDoc(uid: string): boolean | null {
  const current = readStoredClipboard();
  if (current === null) return null;
  const kept = current.filter((item) => item.uid !== uid);
  if (kept.length === current.length) return false;
  if (!writeClipboardDocs(kept)) return null;
  window.dispatchEvent(new Event('clipboard-changed'));
  return true;
}

/**
 * Calls `listener` whenever the clipboard may have changed: a `clipboard-changed` from this tab, or
 * a `storage` event for the clipboard's key from another tab (or one that cleared all storage).
 * Returns the function that stops listening, for the caller's `DestroyRef`.
 *
 * A view that keeps its own copy of the clipboard rereads it here, so a later write never starts
 * from a copy that misses what another view added meanwhile (the full-screen viewer over a page).
 */
export function watchClipboard(listener: () => void): () => void {
  const onChange = (event: Event) => {
    if (
      event instanceof StorageEvent &&
      event.key !== null &&
      event.key !== CLIPBOARD_STORAGE_KEY
    ) {
      return;
    }
    listener();
  };
  window.addEventListener('clipboard-changed', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener('clipboard-changed', onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The translation key that says what {@link addClipboardDocs} did, given its count (NXSAT-868):
 * "Added N items to clipboard.", "Selected items are already in clipboard." for none, or "Failed
 * to add items to clipboard." when storage refused them (`null`). The count is the key's `count`
 * parameter.
 */
export function clipboardAddedMessageKey(added: number | null): string {
  if (added === null) return 'app.message.failed-to-add-clipboard-items';
  if (added === 0) return 'app.message.selected-items-are-already-in-clipboard';
  return added === 1
    ? 'common.count.added-to-clipboard-one'
    : 'common.count.added-to-clipboard-many';
}

/**
 * Web UI `nuxeo-clipboard.canPaste`: target must be folderish and allow each item type.
 * Items without `type` skip subtype validation (backward compatible with older clipboard data).
 */
export function canPasteClipboard(
  items: ClipboardDoc[],
  target: NuxeoDocument | null | undefined,
): boolean {
  if (!items.length || !target || !isFolderishDocument(target)) {
    return false;
  }

  const allowedTypes = parseDocumentSubtypes(target);
  if (allowedTypes.length === 0) {
    return true;
  }

  return items.every((item) => !item.type || allowedTypes.includes(item.type));
}
