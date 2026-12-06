import * as Path from 'path'
import * as os from 'os'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { Branch } from '../../models/branch'
import { ComputedAction } from '../../models/computed-action'
import {
  IPreMergeConflictFile,
  MergeTreeResult,
  PreMergeConflictSource,
} from '../../models/merge'
import { Repository } from '../../models/repository'
import { AppFileStatusKind, WorkingDirectoryStatus } from '../../models/status'
import { git, isGitError } from './core'
import { getBlobContents } from './show'
import { GitError } from 'dugite'

export async function determineMergeability(
  repository: Repository,
  ours: Branch,
  theirs: Branch
) {
  return git(
    [
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      '-z',
      ours.tip.sha,
      theirs.tip.sha,
    ],
    repository.path,
    'determineMergeability',
    { successExitCodes: new Set([0, 1]) }
  )
    .then<MergeTreeResult>(({ stdout }) => {
      // The output will be "<tree-id>\0[<filename>\0]*" so we can get the
      // number of conflicted files by counting the number of null bytes and
      // subtracting one for the tree id.
      const conflictedFiles = (stdout.match(/\0/g)?.length ?? 0) - 1
      return conflictedFiles > 0
        ? { kind: ComputedAction.Conflicts, conflictedFiles }
        : { kind: ComputedAction.Clean }
    })
    .catch<MergeTreeResult>(e =>
      isGitError(e, GitError.CannotMergeUnrelatedHistories)
        ? Promise.resolve({ kind: ComputedAction.Invalid })
        : Promise.reject(e)
    )
}

const mergeFileSuccessExitCodes = new Set(
  Array.from({ length: 128 }, (_, i) => i)
)

function parseMergeTreeOutput(stdout: string): {
  readonly treeSha: string
  readonly conflictedPaths: ReadonlyArray<string>
} {
  const parts = stdout.split('\0')
  const treeSha = parts[0] ?? ''
  const conflictedPaths = parts.slice(1).filter(p => p.length > 0)

  return { treeSha, conflictedPaths }
}

async function getMergeBaseSha(
  repository: Repository,
  oursSha: string,
  theirsSha: string
): Promise<string | null> {
  try {
    const result = await git(
      ['merge-base', oursSha, theirsSha],
      repository.path,
      'getMergeBaseForPreMergeConflict',
      { successExitCodes: new Set([0, 1]) }
    )
    if (result.exitCode !== 0) {
      return null
    }
    const sha = result.stdout.trim()
    return sha.length > 0 ? sha : null
  } catch {
    return null
  }
}

async function getChangedPathsBetween(
  repository: Repository,
  baseSha: string,
  targetSha: string
): Promise<ReadonlySet<string>> {
  try {
    const result = await git(
      ['diff', '--name-only', '-z', baseSha, targetSha],
      repository.path,
      'getChangedPathsForPreMergeConflict',
      { successExitCodes: new Set([0]) }
    )
    return new Set(result.stdout.split('\0').filter(p => p.length > 0))
  } catch {
    return new Set()
  }
}

async function getBlobContentsOrEmpty(
  repository: Repository,
  commitish: string,
  filePath: string
): Promise<Buffer> {
  try {
    return await getBlobContents(repository, commitish, filePath)
  } catch {
    return Buffer.alloc(0)
  }
}

async function mergeWorkingFileWithTheirs(
  repository: Repository,
  ours: Branch,
  theirs: Branch,
  mergeBaseSha: string,
  filePath: string
): Promise<{
  readonly hasConflicts: boolean
  readonly mergedContent: string
} | null> {
  const tmpDir = await mkdtemp(Path.join(os.tmpdir(), 'gh-desktop-merge-'))
  try {
    const baseBuffer = await getBlobContentsOrEmpty(
      repository,
      mergeBaseSha,
      filePath
    )
    const theirsBuffer = await getBlobContentsOrEmpty(
      repository,
      theirs.tip.sha,
      filePath
    )

    const basePath = Path.join(tmpDir, 'base')
    const theirsPath = Path.join(tmpDir, 'theirs')
    await writeFile(basePath, baseBuffer)
    await writeFile(theirsPath, theirsBuffer)

    const workingFilePath = Path.join(repository.path, filePath)
    const result = await git(
      [
        'merge-file',
        '-p',
        '-L',
        `${ours.name} (Working Directory)`,
        '-L',
        'base',
        '-L',
        theirs.name,
        workingFilePath,
        basePath,
        theirsPath,
      ],
      repository.path,
      'mergeWorkingFileWithTheirs',
      { successExitCodes: mergeFileSuccessExitCodes }
    )

    return {
      hasConflicts: result.exitCode > 0,
      mergedContent: result.stdout,
    }
  } catch {
    return null
  } finally {
    await rm(tmpDir, { recursive: true, force: true })
  }
}

function isWorkingDirectoryTextCandidate(kind: AppFileStatusKind): boolean {
  return (
    kind === AppFileStatusKind.Modified ||
    kind === AppFileStatusKind.New ||
    kind === AppFileStatusKind.Untracked ||
    kind === AppFileStatusKind.Renamed
  )
}

/**
 * Detect files that would conflict if `theirs` were merged into `ours` (and
 * uncommitted working directory changes).
 */
export async function detectPreMergeConflicts(
  repository: Repository,
  ours: Branch,
  theirs: Branch,
  workingDirectory: WorkingDirectoryStatus
): Promise<ReadonlyMap<string, IPreMergeConflictFile>> {
  const conflicts = new Map<string, IPreMergeConflictFile>()

  try {
    const mergeTreeResult = await git(
      [
        'merge-tree',
        '--write-tree',
        '--name-only',
        '--no-messages',
        '-z',
        ours.tip.sha,
        theirs.tip.sha,
      ],
      repository.path,
      'detectPreMergeConflicts',
      { successExitCodes: new Set([0, 1]) }
    )

    const { conflictedPaths } = parseMergeTreeOutput(mergeTreeResult.stdout)
    for (const path of conflictedPaths) {
      conflicts.set(path, { path, source: 'committed' })
    }
  } catch {
    return conflicts
  }

  const candidateFiles = workingDirectory.files.filter(
    f =>
      !conflicts.has(f.path) && isWorkingDirectoryTextCandidate(f.status.kind)
  )

  if (candidateFiles.length === 0) {
    return conflicts
  }

  const mergeBaseSha = await getMergeBaseSha(
    repository,
    ours.tip.sha,
    theirs.tip.sha
  )
  if (mergeBaseSha === null) {
    return conflicts
  }

  const theirsChangedPaths = await getChangedPathsBetween(
    repository,
    mergeBaseSha,
    theirs.tip.sha
  )

  for (const file of candidateFiles) {
    if (!theirsChangedPaths.has(file.path)) {
      continue
    }

    const merged = await mergeWorkingFileWithTheirs(
      repository,
      ours,
      theirs,
      mergeBaseSha,
      file.path
    )
    if (merged !== null && merged.hasConflicts) {
      conflicts.set(file.path, {
        path: file.path,
        source: 'working-directory',
      })
    }
  }

  return conflicts
}

/**
 * Retrieve the conflicted source file content (including Git conflict markers)
 * for a pre-merge conflicted file.
 */
export async function getPreMergeConflictContent(
  repository: Repository,
  ours: Branch,
  theirs: Branch,
  filePath: string,
  source: PreMergeConflictSource
): Promise<string | null> {
  if (source === 'committed') {
    try {
      const mergeTreeResult = await git(
        [
          'merge-tree',
          '--write-tree',
          '--name-only',
          '--no-messages',
          '-z',
          ours.tip.sha,
          theirs.tip.sha,
        ],
        repository.path,
        'getPreMergeConflictTree',
        { successExitCodes: new Set([0, 1]) }
      )

      const { treeSha } = parseMergeTreeOutput(mergeTreeResult.stdout)
      if (treeSha.length === 0) {
        return null
      }

      const blob = await getBlobContents(repository, treeSha, filePath)
      return blob.toString('utf8')
    } catch {
      return null
    }
  }

  const mergeBaseSha = await getMergeBaseSha(
    repository,
    ours.tip.sha,
    theirs.tip.sha
  )
  if (mergeBaseSha === null) {
    return null
  }

  const merged = await mergeWorkingFileWithTheirs(
    repository,
    ours,
    theirs,
    mergeBaseSha,
    filePath
  )

  return merged !== null && merged.hasConflicts ? merged.mergedContent : null
}
