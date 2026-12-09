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
 * characters of the display name. Upper-casing comes first because it can lengthen a string
 * ("ﬁ" becomes "FI"): the result is then two characters the avatar draws unchanged.
 */
export function profileInitials(names: ProfileNames | undefined, username: string | null): string {
  const first = names?.firstName?.trim();
  const last = names?.lastName?.trim();
  if (first && last) return (first[0] + last[0]).toUpperCase().slice(0, 2);
  return profileDisplayName(names, username).toUpperCase().slice(0, 2);
}
