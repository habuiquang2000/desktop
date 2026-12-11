import { getStringArray, setStringArray } from '../../local-storage'

export const hiddenGitIgnoresKey = 'hidden-gitignore-names'

/**
 * Retrieve the list of `.gitignore` template names hidden from the
 * Create Repository gitignore dropdown.
 */
export function getHiddenGitIgnores(): ReadonlyArray<string> {
  return getStringArray(hiddenGitIgnoresKey)
}

/**
 * Persist the list of `.gitignore` template names hidden from the
 * Create Repository gitignore dropdown.
 */
export function setHiddenGitIgnores(names: ReadonlyArray<string>): void {
  setStringArray(hiddenGitIgnoresKey, names)
}

/**
 * Filter all available `.gitignore` template names by excluding any names
 * marked as hidden.
 */
export function filterVisibleGitIgnores(
  allNames: ReadonlyArray<string>,
  hiddenNames: ReadonlyArray<string>
): ReadonlyArray<string> {
  if (hiddenNames.length === 0) {
    return allNames
  }

  const hiddenSet = new Set(hiddenNames)
  return allNames.filter(name => !hiddenSet.has(name))
}
