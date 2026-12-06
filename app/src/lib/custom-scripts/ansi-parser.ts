export interface IAnsiStyle {
  readonly fg?: string
  readonly bg?: string
  readonly bold?: boolean
  readonly dim?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  readonly strikethrough?: boolean
}

export interface IAnsiSegment {
  readonly text: string
  readonly style: IAnsiStyle
}

export interface IAnsiLineResult {
  readonly segments: ReadonlyArray<IAnsiSegment>
  readonly endStyle: IAnsiStyle
}

// GitHub Dark / One Dark inspired terminal palette for crisp legibility on #0d1117
const STANDARD_COLORS: ReadonlyArray<string> = [
  '#484f58', // 0: black
  '#ff7b72', // 1: red
  '#3fb950', // 2: green
  '#d29922', // 3: yellow
  '#58a6ff', // 4: blue
  '#bc8cff', // 5: magenta
  '#39c5cf', // 6: cyan
  '#b1bac4', // 7: white
]

const BRIGHT_COLORS: ReadonlyArray<string> = [
  '#6e7681', // 8: bright black (gray)
  '#ffa198', // 9: bright red
  '#56d364', // 10: bright green
  '#e3b341', // 11: bright yellow
  '#79c0ff', // 12: bright blue
  '#d2a8ff', // 13: bright magenta
  '#56d4dd', // 14: bright cyan
  '#f0f6fc', // 15: bright white
]

function color256ToHex(index: number): string | undefined {
  if (index < 0 || index > 255) {
    return undefined
  }
  if (index < 8) {
    return STANDARD_COLORS[index]
  }
  if (index < 16) {
    return BRIGHT_COLORS[index - 8]
  }
  if (index < 232) {
    const n = index - 16
    const r = Math.floor(n / 36)
    const g = Math.floor((n % 36) / 6)
    const b = n % 6
    const toChannel = (v: number) => (v === 0 ? 0 : 55 + v * 40)
    return `rgb(${toChannel(r)}, ${toChannel(g)}, ${toChannel(b)})`
  }
  const gray = 8 + (index - 232) * 10
  return `rgb(${gray}, ${gray}, ${gray})`
}

// Matches OSC sequences (\x1b]...\x07 or \x1b]...\x1b\\) and CSI sequences (\x1b[...<letter>)
// eslint-disable-next-line no-control-regex
const ANSI_TOKEN_REGEX =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[([0-9;?]*)([A-Za-z])|\x1b[^[\]]/g

function applySgrCodes(current: IAnsiStyle, params: string): IAnsiStyle {
  if (params === '' || params === '0') {
    return {}
  }

  const codes = params.split(';').map(p => (p === '' ? 0 : parseInt(p, 10)))
  let next: {
    fg?: string
    bg?: string
    bold?: boolean
    dim?: boolean
    italic?: boolean
    underline?: boolean
    strikethrough?: boolean
  } = { ...current }

  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]
    if (Number.isNaN(code)) {
      continue
    }

    if (code === 0) {
      next = {}
    } else if (code === 1) {
      next.bold = true
    } else if (code === 2) {
      next.dim = true
    } else if (code === 3) {
      next.italic = true
    } else if (code === 4) {
      next.underline = true
    } else if (code === 9) {
      next.strikethrough = true
    } else if (code === 22) {
      delete next.bold
      delete next.dim
    } else if (code === 23) {
      delete next.italic
    } else if (code === 24) {
      delete next.underline
    } else if (code === 29) {
      delete next.strikethrough
    } else if (code >= 30 && code <= 37) {
      next.fg = STANDARD_COLORS[code - 30]
    } else if (code === 39) {
      delete next.fg
    } else if (code >= 40 && code <= 47) {
      next.bg = STANDARD_COLORS[code - 40]
    } else if (code === 49) {
      delete next.bg
    } else if (code >= 90 && code <= 97) {
      next.fg = BRIGHT_COLORS[code - 90]
    } else if (code >= 100 && code <= 107) {
      next.bg = BRIGHT_COLORS[code - 100]
    } else if (code === 38 || code === 48) {
      const isForeground = code === 38
      const mode = codes[i + 1]
      if (mode === 5 && i + 2 < codes.length) {
        const color = color256ToHex(codes[i + 2])
        if (color) {
          if (isForeground) {
            next.fg = color
          } else {
            next.bg = color
          }
        }
        i += 2
      } else if (mode === 2 && i + 4 < codes.length) {
        const r = Math.max(0, Math.min(255, codes[i + 2]))
        const g = Math.max(0, Math.min(255, codes[i + 3]))
        const b = Math.max(0, Math.min(255, codes[i + 4]))
        const color = `rgb(${r}, ${g}, ${b})`
        if (isForeground) {
          next.fg = color
        } else {
          next.bg = color
        }
        i += 4
      }
    }
  }

  return next
}

/**
 * Resolves carriage returns (`\r`) within a single line so progress bars / spinners
 * display their latest overwritten state cleanly instead of piling up raw characters.
 */
function resolveCarriageReturns(line: string): string {
  if (!line.includes('\r')) {
    return line
  }
  const parts = line.split('\r')
  // Keep the last non-empty overwrite, or empty if all empty
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i].length > 0) {
      return parts[i]
    }
  }
  return ''
}

/**
 * Parses a single line of terminal output containing ANSI escape sequences into styled segments.
 */
export function parseAnsiLine(
  rawLine: string,
  initialStyle: IAnsiStyle = {}
): IAnsiLineResult {
  const line = resolveCarriageReturns(rawLine)
  const segments: IAnsiSegment[] = []
  let style: IAnsiStyle = initialStyle
  let lastIndex = 0

  ANSI_TOKEN_REGEX.lastIndex = 0
  let match: RegExpExecArray | null = ANSI_TOKEN_REGEX.exec(line)

  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: line.slice(lastIndex, match.index),
        style,
      })
    }

    const csiParams = match[1]
    const csiCommand = match[2]
    if (csiCommand === 'm' && csiParams !== undefined) {
      style = applySgrCodes(style, csiParams)
    }

    lastIndex = ANSI_TOKEN_REGEX.lastIndex
    match = ANSI_TOKEN_REGEX.exec(line)
  }

  if (lastIndex < line.length) {
    segments.push({
      text: line.slice(lastIndex),
      style,
    })
  }

  return { segments, endStyle: style }
}

/**
 * Strips all ANSI escape sequences from text (useful when copying clean output to clipboard).
 */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_TOKEN_REGEX, '')
}
