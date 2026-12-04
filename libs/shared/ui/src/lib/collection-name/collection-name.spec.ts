import { describe, expect, it } from 'vitest';

import { COLLECTION_NAME_MAX_LENGTH, validateCollectionName } from './collection-name';

describe('validateCollectionName', () => {
  const others = ['Brand assets 2026', 'Contract review'];

  it('refuses an empty name and one made only of white space', () => {
    expect(validateCollectionName('', others)).toBe('empty');
    expect(validateCollectionName('   \t', others)).toBe('empty');
  });

  it('refuses a name another collection has, ignoring case and surrounding white space', () => {
    expect(validateCollectionName('Brand assets 2026', others)).toBe('duplicate');
    expect(validateCollectionName('  brand ASSETS 2026 ', others)).toBe('duplicate');
  });

  it('accepts a new name, including one that only contains another name', () => {
    expect(validateCollectionName('Brand assets', others)).toBeNull();
    expect(validateCollectionName('Contract review 2', others)).toBeNull();
  });

  it('accepts any name when there are no other collections', () => {
    expect(validateCollectionName('First', [])).toBeNull();
  });

  it('lets a collection keep its own name, because the caller leaves it out of `otherNames`', () => {
    expect(validateCollectionName('Contract REVIEW', ['Brand assets 2026'])).toBeNull();
  });

  it('exposes the 120 character limit the inline rename enforces', () => {
    expect(COLLECTION_NAME_MAX_LENGTH).toBe(120);
  });
});
