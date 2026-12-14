import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NuxeoDocument } from '../models/document.model';
import {
  addClipboardDocs,
  canPasteClipboard,
  clipboardAddedMessageKey,
  CLIPBOARD_STORAGE_KEY,
  readClipboardDocs,
  removeClipboardDoc,
  writeClipboardDocs,
  type ClipboardDoc,
} from './clipboard.utils';

function folderWithSubtypes(types: string[]): NuxeoDocument {
  return {
    uid: 'folder-1',
    title: 'Folder',
    type: 'Folder',
    path: '/default-domain/workspaces/folder',
    lastModified: '2026-01-01T00:00:00.000Z',
    properties: {},
    contextParameters: {
      subtypes: types.map((type) => ({ type })),
    },
  };
}

describe('readClipboardDocs', () => {
  afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

  it('filters out entries with non-string type', () => {
    localStorage.setItem(
      CLIPBOARD_STORAGE_KEY,
      JSON.stringify([
        { uid: 'a', title: 'A', type: 'File' },
        { uid: 'b', title: 'B', type: 123 },
      ]),
    );
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A', type: 'File' }]);
  });
});

describe('canPasteClipboard', () => {
  const items: ClipboardDoc[] = [{ uid: 'a', title: 'Doc A', type: 'File' }];

  it('returns false when clipboard is empty', () => {
    expect(canPasteClipboard([], folderWithSubtypes(['File']))).toBe(false);
  });

  it('returns false when target is null', () => {
    expect(canPasteClipboard(items, null)).toBe(false);
  });

  it('returns false when target is not folderish', () => {
    const file: NuxeoDocument = {
      uid: 'f1',
      title: 'File',
      type: 'File',
      path: '/file',
      lastModified: '2026-01-01T00:00:00.000Z',
      properties: {},
    };
    expect(canPasteClipboard(items, file)).toBe(false);
  });

  it('returns true when target has no subtypes enricher', () => {
    const folder: NuxeoDocument = {
      uid: 'folder-1',
      title: 'Folder',
      type: 'Folder',
      path: '/folder',
      lastModified: '2026-01-01T00:00:00.000Z',
      properties: {},
    };
    expect(canPasteClipboard(items, folder)).toBe(true);
  });

  it('returns true when every item type is allowed', () => {
    expect(canPasteClipboard(items, folderWithSubtypes(['File', 'Folder']))).toBe(true);
  });

  it('returns false when an item type is not allowed', () => {
    expect(canPasteClipboard(items, folderWithSubtypes(['Folder']))).toBe(false);
  });

  it('allows items without type for backward compatibility', () => {
    const legacy: ClipboardDoc[] = [{ uid: 'a', title: 'Doc A' }];
    expect(canPasteClipboard(legacy, folderWithSubtypes(['Folder']))).toBe(true);
  });
});

describe('addClipboardDocs', () => {
  afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

  it('adds what is not there yet, once each, after what is, and tells the clipboard views', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    const changed = vi.fn();
    window.addEventListener('clipboard-changed', changed);
    try {
      expect(
        addClipboardDocs([
          { uid: 'a', title: 'A' },
          { uid: 'b', title: 'B', type: 'File' },
          { uid: 'b', title: 'B', type: 'File' },
        ]),
      ).toBe(1);
    } finally {
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([
      { uid: 'a', title: 'A' },
      { uid: 'b', title: 'B', type: 'File' },
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('adds nothing when every one is there already', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    expect(addClipboardDocs([{ uid: 'a', title: 'A' }])).toBe(0);
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A' }]);
  });

  it('says nothing was added, and tells no view, when storage refuses the write', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    const changed = vi.fn();
    window.addEventListener('clipboard-changed', changed);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    try {
      // Load-bearing: null, not the 1 that was meant to be added; and no change is announced.
      expect(addClipboardDocs([{ uid: 'b', title: 'B' }])).toBeNull();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A' }]);
  });

  it('says whether the write was kept', () => {
    expect(writeClipboardDocs([{ uid: 'a', title: 'A' }])).toBe(true);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    try {
      expect(writeClipboardDocs([{ uid: 'b', title: 'B' }])).toBe(false);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('says how many were added, that they were all there, or that none could be', () => {
    expect(clipboardAddedMessageKey(0)).toBe('app.message.selected-items-are-already-in-clipboard');
    expect(clipboardAddedMessageKey(1)).toBe('common.count.added-to-clipboard-one');
    expect(clipboardAddedMessageKey(3)).toBe('common.count.added-to-clipboard-many');
    expect(clipboardAddedMessageKey(null)).toBe('app.message.failed-to-add-clipboard-items');
  });
});

describe('removeClipboardDoc', () => {
  afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

  it('removes exactly that entry, keeps the rest in order, and tells the clipboard views', () => {
    localStorage.setItem(
      CLIPBOARD_STORAGE_KEY,
      JSON.stringify([
        { uid: 'a', title: 'A' },
        { uid: 'b', title: 'B', type: 'File' },
        { uid: 'c', title: 'C' },
      ]),
    );
    const changed = vi.fn();
    window.addEventListener('clipboard-changed', changed);
    try {
      expect(removeClipboardDoc('b')).toBe(true);
    } finally {
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([
      { uid: 'a', title: 'A' },
      { uid: 'c', title: 'C' },
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('removes nothing, writes nothing and tells no view when the entry is not there', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    const changed = vi.fn();
    const write = vi.spyOn(Storage.prototype, 'setItem');
    window.addEventListener('clipboard-changed', changed);
    try {
      expect(removeClipboardDoc('b')).toBe(false);
      // Negative: no write and no change for an entry the clipboard does not hold.
      expect(write).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A' }]);
  });

  it('says it could not remove the entry when storage cannot be read, and writes nothing', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    const changed = vi.fn();
    window.addEventListener('clipboard-changed', changed);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    const write = vi.spyOn(Storage.prototype, 'setItem');
    try {
      // Load-bearing: null, not the `false` (not on the clipboard) an empty read would give, so
      // no caller says "Removed" for an entry that may still be there.
      expect(removeClipboardDoc('a')).toBeNull();
      expect(write).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
      // Readers that only list still see an unreadable clipboard as empty.
      expect(readClipboardDocs()).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A' }]);
  });

  it('says it could not remove the entry, and tells no view, when storage refuses the write', () => {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify([{ uid: 'a', title: 'A' }]));
    const changed = vi.fn();
    window.addEventListener('clipboard-changed', changed);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    try {
      expect(removeClipboardDoc('a')).toBeNull();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      window.removeEventListener('clipboard-changed', changed);
    }
    expect(readClipboardDocs()).toEqual([{ uid: 'a', title: 'A' }]);
  });
});
