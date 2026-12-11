/**
 * The person's time zone as the profile flyout shows it, for example "UTC -8:00 Pacific Time".
 *
 * Nuxeo's user record has no time zone, so this reads the browser's own: the offset in force now,
 * then the zone's name in the page language. Returns an empty string when the browser cannot say,
 * and the flyout then leaves the row out.
 */
export function profileTimeZoneLabel(locale: string, now = new Date(), timeZone?: string): string {
  const part = (loc: string, name: Intl.DateTimeFormatOptions['timeZoneName']): string => {
    const parts = new Intl.DateTimeFormat(loc, { timeZone, timeZoneName: name }).formatToParts(now);
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  };
  try {
    // English for the offset so "GMT-08:00" is always parseable; the page language for the name.
    const offset = /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/.exec(part('en', 'longOffset'));
    if (!offset) return '';
    const sign = offset[1] ?? '+';
    const hours = String(Number(offset[2] ?? '0'));
    const minutes = offset[3] && offset[3] !== '00' ? `:${offset[3]}` : ':00';
    const name = part(locale, 'longGeneric') || part(locale, 'long');
    return `UTC ${sign}${hours}${minutes}${name ? ` ${name}` : ''}`;
  } catch {
    return '';
  }
}
