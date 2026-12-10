import { profileTimeZoneLabel } from './profile-time-zone';

const WINTER = new Date('2026-01-15T12:00:00Z');
const SUMMER = new Date('2026-07-15T12:00:00Z');

describe('profileTimeZoneLabel', () => {
  it('reads like the design: offset, then the zone name', () => {
    expect(profileTimeZoneLabel('en', WINTER, 'America/Los_Angeles')).toBe(
      'UTC -8:00 Pacific Time',
    );
  });

  it('uses the offset in force on that date, not the standard one', () => {
    expect(profileTimeZoneLabel('en', SUMMER, 'America/Los_Angeles')).toBe(
      'UTC -7:00 Pacific Time',
    );
  });

  it('keeps the minutes of a half-hour zone', () => {
    expect(profileTimeZoneLabel('en', WINTER, 'Asia/Kolkata')).toMatch(/^UTC \+5:30 /);
  });

  it('writes a zero offset as +0:00', () => {
    expect(profileTimeZoneLabel('en', WINTER, 'UTC')).toMatch(/^UTC \+0:00/);
  });

  it('names the zone in the page language', () => {
    expect(profileTimeZoneLabel('fr', WINTER, 'America/Los_Angeles')).not.toContain('Pacific Time');
  });

  it('returns nothing for a zone the browser does not know', () => {
    expect(profileTimeZoneLabel('en', WINTER, 'Not/AZone')).toBe('');
  });
});
