import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { type DocumentChange, DocumentChanges } from './document-changes.service';

describe('DocumentChanges', () => {
  let changes: DocumentChanges;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    changes = TestBed.inject(DocumentChanges);
  });

  it('reports each change to whoever listens', () => {
    const seen: DocumentChange[] = [];
    changes.changes.subscribe((change) => seen.push(change));
    changes.updated('a');
    changes.removed('b');
    changes.moved('c');
    expect(seen).toEqual([
      { uid: 'a', kind: 'updated' },
      { uid: 'b', kind: 'removed' },
      { uid: 'c', kind: 'moved' },
    ]);
  });

  it('counts overlapping changes: a document stays in flight until its last one ends', () => {
    // Browse's and a customer's change to the same document, overlapping.
    changes.begin('a');
    changes.begin('a');
    changes.begin('b');
    expect(changes.inFlight()).toEqual(new Set(['a', 'b']));

    changes.end('a');
    // Load-bearing: one of a's two changes is still under way.
    expect(changes.inFlight()).toEqual(new Set(['a', 'b']));

    changes.end('a');
    changes.end('b');
    expect(changes.inFlight().size).toBe(0);
  });

  it('ignores an end with no begin, so it cannot take another change’s place', () => {
    changes.end('a');
    changes.begin('a');
    expect(changes.inFlight()).toEqual(new Set(['a']));
  });
});
