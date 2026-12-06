import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as path from 'path'
import { writeFile } from 'fs/promises'

import { setupEmptyRepository } from '../../helpers/repositories'
import { getStatusOrThrow } from '../../helpers/status'
import { getBranches, git } from '../../../src/lib/git'
import {
  detectPreMergeConflicts,
  getPreMergeConflictContent,
} from '../../../src/lib/git/merge-tree'

describe('git/merge-tree pre-merge conflict detection', () => {
  it('detects working-directory conflicts and returns conflict markers', async t => {
    const repository = await setupEmptyRepository(t)
    const filePath = 'conflict.txt'
    const fullPath = path.join(repository.path, filePath)

    // Base commit on default branch
    await writeFile(fullPath, 'line 1\nbase line\nline 3\n', 'utf8')
    await git(['add', filePath], repository.path, 'addBase')
    await git(['commit', '-m', 'base commit'], repository.path, 'commitBase')

    const [defaultBranch] = await getBranches(repository, 'refs/heads/master')
    assert.ok(defaultBranch !== undefined)

    // Create feature branch
    await git(['checkout', '-b', 'feature'], repository.path, 'checkoutFeature')

    // Modify default branch to create a conflicting change
    await git(['checkout', 'master'], repository.path, 'checkoutMaster')
    await writeFile(fullPath, 'line 1\nmaster line\nline 3\n', 'utf8')
    await git(['add', filePath], repository.path, 'addMaster')
    await git(
      ['commit', '-m', 'master change'],
      repository.path,
      'commitMaster'
    )

    const [updatedMaster] = await getBranches(repository, 'refs/heads/master')
    assert.ok(updatedMaster !== undefined)

    // Switch back to feature branch and make an uncommitted conflicting edit
    await git(['checkout', 'feature'], repository.path, 'checkoutFeatureAgain')
    await writeFile(fullPath, 'line 1\nfeature working line\nline 3\n', 'utf8')

    const [featureBranch] = await getBranches(repository, 'refs/heads/feature')
    assert.ok(featureBranch !== undefined)

    const status = await getStatusOrThrow(repository)
    const conflicts = await detectPreMergeConflicts(
      repository,
      featureBranch,
      updatedMaster,
      status.workingDirectory
    )

    const conflict = conflicts.get(filePath)
    assert.ok(conflict !== undefined)
    assert.strictEqual(conflict.source, 'working-directory')

    const content = await getPreMergeConflictContent(
      repository,
      featureBranch,
      updatedMaster,
      filePath,
      conflict.source
    )
    assert.ok(content !== null)
    assert.ok(content.includes('<<<<<<<'))
    assert.ok(content.includes('feature working line'))
    assert.ok(content.includes('======='))
    assert.ok(content.includes('master line'))
    assert.ok(content.includes('>>>>>>>'))
  })
})
