/** Longest collection name the inline rename accepts (design: "maximum 120 characters"). */
export const COLLECTION_NAME_MAX_LENGTH = 120;

/** Longest name the New collection dialog accepts; the design says "Use 80 or fewer". */
export const NEW_COLLECTION_NAME_MAX_LENGTH = 80;

export type CollectionNameError = 'empty' | 'duplicate' | 'too-long';

/**
 * Why a collection name is not acceptable, or `null` when it is.
 *
 * A name is empty when it has no characters besides white space, and a duplicate when another
 * collection has the same name once both are trimmed and compared without regard to case. The
 * caller passes the names of the *other* collections, so renaming a collection to its own name,
 * or to its own name in another case, is allowed.
 */
export function validateCollectionName(
  name: string,
  otherNames: readonly string[],
  /** A softer limit than the field's own `maxlength`: longer is refused with how much to remove. */
  maxLength?: number,
): CollectionNameError | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  if (maxLength !== undefined && trimmed.length > maxLength) return 'too-long';
  const wanted = trimmed.toLocaleLowerCase();
  return otherNames.some((other) => other.trim().toLocaleLowerCase() === wanted)
    ? 'duplicate'
    : null;
}
