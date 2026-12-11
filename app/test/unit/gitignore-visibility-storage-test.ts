import { beforeEach, describe, it } from 'node:test'
import assert from 'node:assert'
import {
  filterVisibleGitIgnores,
  getHiddenGitIgnores,
  hiddenGitIgnoresKey,
  setHiddenGitIgnores,
} from '../../src/lib/stores/helpers/gitignore-visibility-storage'

describe('gitignore-visibility-storage', () => {
  beforeEach(() => {
    localStorage.removeItem(hiddenGitIgnoresKey)
  })

  it('returns an empty array when no hidden gitignores are stored', () => {
    assert.deepEqual(getHiddenGitIgnores(), [])
  })

  it('persists and retrieves hidden gitignore names', () => {
    const hidden = ['Ada', 'Agda', 'VisualStudio']
    setHiddenGitIgnores(hidden)
    assert.deepEqual(getHiddenGitIgnores(), hidden)
  })

  it('returns all names when hidden list is empty', () => {
    const allNames = ['Actionscript', 'Ada', 'Node', 'Python']
    assert.deepEqual(filterVisibleGitIgnores(allNames, []), allNames)
  })

  it('excludes hidden names while preserving order', () => {
    const allNames = ['Actionscript', 'Ada', 'Node', 'Python', 'VisualStudio']
    const hidden = ['Actionscript', 'Ada']
    assert.deepEqual(filterVisibleGitIgnores(allNames, hidden), [
      'Node',
      'Python',
      'VisualStudio',
    ])
  })

  it('returns empty array when all names are hidden', () => {
    const allNames = ['Node', 'Python']
    assert.deepEqual(filterVisibleGitIgnores(allNames, allNames), [])
  })
})
