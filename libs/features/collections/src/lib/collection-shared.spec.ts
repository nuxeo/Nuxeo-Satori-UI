import type { NuxeoAce, NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';
import { describe, expect, it } from 'vitest';

import { isSharedCollection, sharedWith } from './collection-shared';

function ace(username: string, extra: Partial<NuxeoAce> = {}): NuxeoAce {
  return {
    id: username,
    username,
    externalUser: false,
    permission: 'Read',
    granted: true,
    creator: null,
    begin: null,
    end: null,
    status: 'effective',
    ...extra,
  };
}

function collection(acls: { name: string; aces: NuxeoAce[] }[] | undefined): NuxeoDocument {
  return {
    uid: 'c',
    title: 'C',
    type: 'Collection',
    path: '/c',
    lastModified: '',
    properties: {},
    contextParameters: acls ? { acls } : {},
  };
}

describe('isSharedCollection', () => {
  it('is shared when its local ACL grants someone other than the owner', () => {
    expect(isSharedCollection(collection([{ name: 'local', aces: [ace('bob')] }]), 'alice')).toBe(
      true,
    );
  });

  it('is not shared when only the owner has access', () => {
    expect(isSharedCollection(collection([{ name: 'local', aces: [ace('alice')] }]), 'alice')).toBe(
      false,
    );
  });

  it('does not count the administrators or Everyone as people it was shared with', () => {
    const aces = [ace('Administrator'), ace('administrators'), ace('Everyone')];
    expect(isSharedCollection(collection([{ name: 'local', aces }]), 'alice')).toBe(false);
  });

  it('ignores a denial, an ended or pending grant, and ACLs that are not local', () => {
    const acls = [
      {
        name: 'local',
        aces: [
          ace('bob', { granted: false }),
          ace('carol', { status: 'archived' }),
          ace('dave', { status: 'pending' }),
        ],
      },
      { name: 'inherited', aces: [ace('erin')] },
    ];
    expect(isSharedCollection(collection(acls), 'alice')).toBe(false);
  });

  it('is not shared when the ACLs were not returned, rather than guessing', () => {
    expect(isSharedCollection(collection(undefined), 'alice')).toBe(false);
  });

  it('counts any other person when the acting user is not known', () => {
    expect(isSharedCollection(collection([{ name: 'local', aces: [ace('bob')] }]), null)).toBe(
      true,
    );
  });
});

describe('the owner is the creator, not the viewer', () => {
  const made = (creator: string, aces: NuxeoAce[]): NuxeoDocument => ({
    ...collection([{ name: 'local', aces }]),
    properties: { 'dc:creator': creator },
  });

  it('is not shared for an administrator looking at a private collection of someone else', () => {
    expect(isSharedCollection(made('alice', [ace('alice')]), 'admin')).toBe(false);
  });

  it('lists the viewer when the collection was shared with them', () => {
    expect(sharedWith(made('alice', [ace('alice'), ace('bob')]), 'bob')).toEqual(['bob']);
    expect(isSharedCollection(made('alice', [ace('alice'), ace('bob')]), 'bob')).toBe(true);
  });
});

describe('sharedWith', () => {
  it('names each principal once, in the order granted, leaving out the owner and the administrators', () => {
    const aces = [ace('alice'), ace('members'), ace('Administrator'), ace('bob'), ace('members')];
    expect(sharedWith(collection([{ name: 'local', aces }]), 'alice')).toEqual(['members', 'bob']);
  });

  it('names no one when nothing is shared', () => {
    expect(sharedWith(collection([{ name: 'local', aces: [ace('alice')] }]), 'alice')).toEqual([]);
    expect(sharedWith(collection(undefined), 'alice')).toEqual([]);
  });
});
