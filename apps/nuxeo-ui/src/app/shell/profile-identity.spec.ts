import { profileDisplayName, profileInitials } from './profile-identity';

describe('profileDisplayName', () => {
  it('joins first and last name', () => {
    expect(profileDisplayName({ firstName: 'Nora', lastName: 'Updike' }, 'nupdike')).toBe(
      'Nora Updike',
    );
  });

  it('uses the one name there is', () => {
    expect(profileDisplayName({ firstName: 'Nora', lastName: '' }, 'nupdike')).toBe('Nora');
  });

  it('falls back to the username when the names are blank or the record is missing', () => {
    expect(profileDisplayName({ firstName: ' ', lastName: '' }, 'Administrator')).toBe(
      'Administrator',
    );
    expect(profileDisplayName(undefined, 'Administrator')).toBe('Administrator');
  });

  it('says User when there is nothing at all', () => {
    expect(profileDisplayName(undefined, null)).toBe('User');
  });
});

describe('profileInitials', () => {
  it('takes the first letter of each name', () => {
    expect(profileInitials({ firstName: 'nora', lastName: 'updike' }, 'x')).toBe('NU');
  });

  it('takes the first two characters of the username when there are no names', () => {
    expect(profileInitials(undefined, 'Administrator')).toBe('AD');
  });

  it('takes the first two characters of a single name', () => {
    expect(profileInitials({ firstName: 'Nora' }, 'x')).toBe('NO');
  });

  it('stays at two characters when upper-casing lengthens a letter', () => {
    expect(profileInitials(undefined, 'ﬁsh')).toBe('FI');
  });

  it('keeps a character outside the Basic Multilingual Plane whole', () => {
    expect(profileInitials({ firstName: '𠮷', lastName: '田' }, 'x')).toBe('𠮷田');
    expect(profileInitials(undefined, '𠮷田')).toBe('𠮷田');
  });

  it('keeps a combining mark with its letter', () => {
    expect(profileInitials({ firstName: 'émile', lastName: 'Zola' }, 'x')).toBe('ÉZ');
  });
});
