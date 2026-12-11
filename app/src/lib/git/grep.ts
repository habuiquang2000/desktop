import { git } from './core'

export interface ISearchFilesOptions {
  readonly query: string
  readonly caseSensitive: boolean
  readonly wholeWord: boolean
  readonly useRegex: boolean
  readonly includeGlob: string
  readonly excludeGlob: string
  readonly maxResults?: number
}

export interface ISearchMatch {
  readonly lineNumber: number
  readonly column: number
  readonly lineText: string
  readonly matchLength: number
}

export interface ISearchFileResult {
  readonly filePath: string
  readonly matches: ReadonlyArray<ISearchMatch>
}

export interface ISearchFilesResult {
  readonly files: ReadonlyArray<ISearchFileResult>
  readonly totalMatches: number
  readonly truncated: boolean
  readonly error?: string
}

const DefaultMaxSearchResults = 1000

function computeMatchLength(
  lineText: string,
  columnOneBased: number,
  query: string,
  options: Pick<ISearchFilesOptions, 'caseSensitive' | 'useRegex'>
): number {
  if (!options.useRegex) {
    return query.length
  }

  const startIndex = Math.max(0, columnOneBased - 1)
  const slice = lineText.slice(startIndex)
  try {
    const flags = options.caseSensitive ? '' : 'i'
    const regex = new RegExp(query, flags)
    const match = regex.exec(slice)
    if (match && match[0].length > 0) {
      return match[0].length
    }
  } catch {
    // Fall back to 1-char highlight if regex cannot be constructed in JS
  }
  return Math.max(1, Math.min(query.length, slice.length))
}

export function parseGitGrepOutput(
  stdout: string,
  query: string,
  options: Pick<ISearchFilesOptions, 'caseSensitive' | 'useRegex'>,
  maxResults: number = DefaultMaxSearchResults
): ISearchFilesResult {
  if (!stdout || query.length === 0) {
    return { files: [], totalMatches: 0, truncated: false }
  }

  const lines = stdout.split(/\r?\n/)
  const fileMap = new Map<string, ISearchMatch[]>()
  let totalMatches = 0
  let truncated = false

  const linePattern = /^(.+?):(\d+):(\d+):(.*)$/

  for (const rawLine of lines) {
    if (rawLine.length === 0) {
      continue
    }

    const parsed = linePattern.exec(rawLine)
    if (!parsed) {
      continue
    }

    if (totalMatches >= maxResults) {
      truncated = true
      break
    }

    const [, filePath, lineStr, colStr, lineText] = parsed
    const lineNumber = Number.parseInt(lineStr, 10)
    const column = Number.parseInt(colStr, 10)

    if (Number.isNaN(lineNumber) || Number.isNaN(column)) {
      continue
    }

    const matchLength = computeMatchLength(lineText, column, query, options)
    let matches = fileMap.get(filePath)
    if (!matches) {
      matches = []
      fileMap.set(filePath, matches)
    }

    matches.push({
      lineNumber,
      column,
      lineText,
      matchLength,
    })
    totalMatches++
  }

  const files: ISearchFileResult[] = []
  for (const [filePath, matches] of fileMap.entries()) {
    files.push({ filePath, matches })
  }

  return { files, totalMatches, truncated }
}

function parseGlobList(raw: string): ReadonlyArray<string> {
  return raw
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0)
}

/**
 * Search tracked files in a repository using `git grep`.
 */
export async function searchRepositoryFiles(
  repositoryPath: string,
  options: ISearchFilesOptions
): Promise<ISearchFilesResult> {
  const query = options.query
  if (query.trim().length === 0) {
    return { files: [], totalMatches: 0, truncated: false }
  }

  const args: string[] = ['grep', '-n', '-I', '--column']

  if (!options.caseSensitive) {
    args.push('-i')
  }
  if (options.wholeWord) {
    args.push('-w')
  }
  args.push(options.useRegex ? '-E' : '-F')
  args.push('-e', query)

  const includes = parseGlobList(options.includeGlob)
  const excludes = parseGlobList(options.excludeGlob)

  if (includes.length > 0 || excludes.length > 0) {
    args.push('--')
    for (const pattern of includes) {
      args.push(pattern)
    }
    for (const pattern of excludes) {
      args.push(`:!${pattern}`)
    }
  }

  const result = await git(args, repositoryPath, 'searchRepositoryFiles', {
    successExitCodes: new Set([0, 1, 2]),
  })

  if (result.exitCode === 2) {
    return {
      files: [],
      totalMatches: 0,
      truncated: false,
      error: result.stderr.trim() || 'Invalid search pattern',
    }
  }

  if (result.exitCode === 1) {
    return { files: [], totalMatches: 0, truncated: false }
  }

  return parseGitGrepOutput(
    result.stdout,
    query,
    options,
    options.maxResults ?? DefaultMaxSearchResults
  )
}
