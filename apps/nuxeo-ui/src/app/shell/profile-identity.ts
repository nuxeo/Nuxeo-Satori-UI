import { nxsInitials } from '@nuxeo/satori-platform/components';

/** The parts of a Nuxeo user record the profile flyout reads. */
export interface ProfileNames {
  readonly firstName?: string | null;
  readonly lastName?: string | null;
}

/** First and last name, or the username while the record is loading or has neither. */
export function profileDisplayName(
  names: ProfileNames | undefined,
  username: string | null,
): string {
  const full = [names?.firstName, names?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return full || (username ?? 'User');
}

/**
 * The initials the avatar draws: first letters of the first and last name, else the first two
 * characters of the display name. Letters are taken whole (a character outside the Basic Multilingual
 * Plane, or one with a combining mark, is never cut in half) and upper-cased before the result is
 * cut to two, because upper-casing can lengthen a letter ("ﬁ" becomes "FI").
 */
export function profileInitials(names: ProfileNames | undefined, username: string | null): string {
  const first = names?.firstName?.trim();
  const last = names?.lastName?.trim();
  if (first && last) return nxsInitials(nxsInitials(first, 1) + nxsInitials(last, 1), 2);
  return nxsInitials(nxsInitials(profileDisplayName(names, username), 2), 2);
}
