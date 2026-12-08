/** Longest collection name the inline rename accepts (design: "maximum 120 characters"). */
export const COLLECTION_NAME_MAX_LENGTH = 120;

export type CollectionNameError = 'empty' | 'duplicate';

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
): CollectionNameError | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  const wanted = trimmed.toLocaleLowerCase();
  return otherNames.some((other) => other.trim().toLocaleLowerCase() === wanted)
    ? 'duplicate'
    : null;
}
