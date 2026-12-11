import assert from 'node:assert'
import { describe, it } from 'node:test'
import { parseGitGrepOutput } from '../../../src/lib/git/grep'

describe('parseGitGrepOutput', () => {
  it('groups matches by file and parses line, column, and matchLength', () => {
    const stdout = [
      'src/app.ts:10:7:const foo = "bar:baz"',
      'src/app.ts:24:12:return foo + 1',
      'src/util.ts:3:1:foo()',
    ].join('\n')

    const result = parseGitGrepOutput(stdout, 'foo', {
      caseSensitive: false,
      useRegex: false,
    })

    assert.equal(result.totalMatches, 3)
    assert.equal(result.truncated, false)
    assert.equal(result.files.length, 2)

    assert.equal(result.files[0].filePath, 'src/app.ts')
    assert.equal(result.files[0].matches.length, 2)
    assert.deepEqual(result.files[0].matches[0], {
      lineNumber: 10,
      column: 7,
      lineText: 'const foo = "bar:baz"',
      matchLength: 3,
    })

    assert.equal(result.files[1].filePath, 'src/util.ts')
    assert.equal(result.files[1].matches[0].lineNumber, 3)
    assert.equal(result.files[1].matches[0].column, 1)
  })

  it('computes regex matchLength from lineText and column', () => {
    const stdout = 'src/index.ts:5:7:const item_42 = true'
    const result = parseGitGrepOutput(stdout, 'item_\\d+', {
      caseSensitive: true,
      useRegex: true,
    })

    assert.equal(result.totalMatches, 1)
    assert.equal(result.files[0].matches[0].matchLength, 7)
  })

  it('truncates when maxResults is exceeded', () => {
    const stdout = [
      'a.ts:1:1:match',
      'a.ts:2:1:match',
      'b.ts:1:1:match',
    ].join('\n')

    const result = parseGitGrepOutput(
      stdout,
      'match',
      { caseSensitive: false, useRegex: false },
      2
    )

    assert.equal(result.totalMatches, 2)
    assert.equal(result.truncated, true)
    assert.equal(result.files.length, 1)
  })
})
