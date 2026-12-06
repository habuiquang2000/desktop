export interface IConflictRegion {
  readonly kind: 'conflict'
  readonly id: number
  readonly startLine: number
  readonly oursLabel: string
  readonly theirsLabel: string
  readonly oursLines: ReadonlyArray<string>
  readonly baseLines: ReadonlyArray<string>
  readonly theirsLines: ReadonlyArray<string>
}

export interface IContextRegion {
  readonly kind: 'context'
  readonly startLine: number
  readonly lines: ReadonlyArray<string>
}

export type ConflictFileSegment = IContextRegion | IConflictRegion

export type ConflictResolutionChoice = 'ours' | 'theirs' | 'both'

const OursMarkerPrefix = '<<<<<<<'
const BaseMarkerPrefix = '|||||||'
const DividerMarkerPrefix = '======='
const TheirsMarkerPrefix = '>>>>>>>'

type ParseState = 'context' | 'ours' | 'base' | 'theirs'

/**
 * Parse a source file containing Git conflict markers into ordered context and
 * conflict segments.
 */
export function parseConflictFile(
  content: string
): ReadonlyArray<ConflictFileSegment> {
  const normalized = content.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')

  const segments: ConflictFileSegment[] = []
  let state: ParseState = 'context'
  let contextLines: string[] = []
  let contextStartLine = 1

  let conflictId = 0
  let conflictStartLine = 1
  let oursLabel = ''
  let theirsLabel = ''
  let oursLines: string[] = []
  let baseLines: string[] = []
  let theirsLines: string[] = []

  const flushContext = () => {
    if (contextLines.length > 0) {
      segments.push({
        kind: 'context',
        startLine: contextStartLine,
        lines: contextLines,
      })
      contextLines = []
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNumber = i + 1

    if (state === 'context') {
      if (line.startsWith(OursMarkerPrefix)) {
        flushContext()
        state = 'ours'
        conflictStartLine = lineNumber
        oursLabel = line.slice(OursMarkerPrefix.length).trim()
        theirsLabel = ''
        oursLines = []
        baseLines = []
        theirsLines = []
      } else {
        if (contextLines.length === 0) {
          contextStartLine = lineNumber
        }
        contextLines.push(line)
      }
      continue
    }

    if (state === 'ours') {
      if (line.startsWith(BaseMarkerPrefix)) {
        state = 'base'
      } else if (line.startsWith(DividerMarkerPrefix)) {
        state = 'theirs'
      } else {
        oursLines.push(line)
      }
      continue
    }

    if (state === 'base') {
      if (line.startsWith(DividerMarkerPrefix)) {
        state = 'theirs'
      } else {
        baseLines.push(line)
      }
      continue
    }

    // state === 'theirs'
    if (line.startsWith(TheirsMarkerPrefix)) {
      theirsLabel = line.slice(TheirsMarkerPrefix.length).trim()
      segments.push({
        kind: 'conflict',
        id: conflictId,
        startLine: conflictStartLine,
        oursLabel,
        theirsLabel,
        oursLines,
        baseLines,
        theirsLines,
      })
      conflictId += 1
      state = 'context'
      contextStartLine = lineNumber + 1
    } else {
      theirsLines.push(line)
    }
  }

  // If a conflict block was unclosed at EOF, preserve remaining lines as context
  // so no source lines are dropped.
  if (state !== 'context') {
    const fallbackLines: string[] = [
      `${OursMarkerPrefix}${oursLabel ? ` ${oursLabel}` : ''}`,
      ...oursLines,
    ]
    if (state === 'base' || baseLines.length > 0) {
      fallbackLines.push(BaseMarkerPrefix, ...baseLines)
    }
    if (state === 'theirs') {
      fallbackLines.push(DividerMarkerPrefix, ...theirsLines)
    }
    segments.push({
      kind: 'context',
      startLine: conflictStartLine,
      lines: fallbackLines,
    })
  } else {
    flushContext()
  }

  return segments
}

/**
 * Count the number of complete conflict regions in a source file.
 */
export function countConflicts(content: string): number {
  return parseConflictFile(content).filter(s => s.kind === 'conflict').length
}

/**
 * Resolve a single conflict region in `content` by replacing the marker block
 * with the chosen side(s), preserving the file's dominant line ending style.
 */
export function resolveConflictRegion(
  content: string,
  conflictId: number,
  choice: ConflictResolutionChoice
): string {
  const lineEnding = content.includes('\r\n') ? '\r\n' : '\n'
  const segments = parseConflictFile(content)
  const outputLines: string[] = []

  for (const segment of segments) {
    if (segment.kind === 'context') {
      outputLines.push(...segment.lines)
      continue
    }

    if (segment.id !== conflictId) {
      outputLines.push(
        segment.oursLabel
          ? `${OursMarkerPrefix} ${segment.oursLabel}`
          : OursMarkerPrefix,
        ...segment.oursLines
      )
      if (segment.baseLines.length > 0) {
        outputLines.push(BaseMarkerPrefix, ...segment.baseLines)
      }
      outputLines.push(
        DividerMarkerPrefix,
        ...segment.theirsLines,
        segment.theirsLabel
          ? `${TheirsMarkerPrefix} ${segment.theirsLabel}`
          : TheirsMarkerPrefix
      )
      continue
    }

    switch (choice) {
      case 'ours':
        outputLines.push(...segment.oursLines)
        break
      case 'theirs':
        outputLines.push(...segment.theirsLines)
        break
      case 'both':
        outputLines.push(...segment.oursLines, ...segment.theirsLines)
        break
    }
  }

  return outputLines.join(lineEnding)
}
