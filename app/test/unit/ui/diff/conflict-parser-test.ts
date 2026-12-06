import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  countConflicts,
  parseConflictFile,
  resolveConflictRegion,
} from '../../../../src/ui/diff/conflict-parser'

describe('conflict-parser', () => {
  it('parses context and conflict regions with line numbers', () => {
    const content = [
      'line 1',
      '<<<<<<< HEAD',
      'ours line',
      '=======',
      'theirs line',
      '>>>>>>> main',
      'line 7',
    ].join('\n')

    const segments = parseConflictFile(content)
    assert.strictEqual(segments.length, 3)

    assert.deepStrictEqual(segments[0], {
      kind: 'context',
      startLine: 1,
      lines: ['line 1'],
    })

    assert.deepStrictEqual(segments[1], {
      kind: 'conflict',
      id: 0,
      startLine: 2,
      oursLabel: 'HEAD',
      theirsLabel: 'main',
      oursLines: ['ours line'],
      baseLines: [],
      theirsLines: ['theirs line'],
    })

    assert.deepStrictEqual(segments[2], {
      kind: 'context',
      startLine: 7,
      lines: ['line 7'],
    })

    assert.strictEqual(countConflicts(content), 1)
  })

  it('supports diff3 base markers', () => {
    const content = [
      '<<<<<<< feature',
      'ours',
      '||||||| base',
      'original',
      '=======',
      'theirs',
      '>>>>>>> main',
    ].join('\n')

    const segments = parseConflictFile(content)
    assert.strictEqual(segments.length, 1)
    assert.strictEqual(segments[0].kind, 'conflict')
    if (segments[0].kind === 'conflict') {
      assert.deepStrictEqual(segments[0].oursLines, ['ours'])
      assert.deepStrictEqual(segments[0].baseLines, ['original'])
      assert.deepStrictEqual(segments[0].theirsLines, ['theirs'])
    }
  })

  it('resolves a specific conflict region while preserving CRLF and other conflicts', () => {
    const content = [
      'top',
      '<<<<<<< HEAD',
      'ours 1',
      '=======',
      'theirs 1',
      '>>>>>>> main',
      'middle',
      '<<<<<<< HEAD',
      'ours 2',
      '=======',
      'theirs 2',
      '>>>>>>> main',
      'bottom',
    ].join('\r\n')

    const resolvedOurs = resolveConflictRegion(content, 0, 'ours')
    assert.strictEqual(countConflicts(resolvedOurs), 1)
    assert.ok(resolvedOurs.includes('top\r\nours 1\r\nmiddle'))
    assert.ok(resolvedOurs.includes('<<<<<<< HEAD\r\nours 2'))

    const resolvedBoth = resolveConflictRegion(resolvedOurs, 0, 'both')
    assert.strictEqual(countConflicts(resolvedBoth), 0)
    assert.strictEqual(
      resolvedBoth,
      ['top', 'ours 1', 'middle', 'ours 2', 'theirs 2', 'bottom'].join('\r\n')
    )
  })
})
