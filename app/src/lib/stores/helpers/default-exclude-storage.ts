import { getBoolean, setBoolean } from '../../local-storage'

export const defaultExcludeEnabledKey = 'changes-default-exclude-enabled'
export const defaultExcludePatternsKey = 'changes-default-exclude-patterns'

export const DefaultExcludeEnabledDefault = true

export const DefaultExcludePatterns: ReadonlyArray<string> = [
  '.agents',
  '.agent',
  'ai',
  '.ai',
  '.codex',
  '.claude',
  '.cursor',
  '.gemini',
  '.obsidian',
  'codex_knowledge_archive',
  'graphify-out',
]

function normalizePattern(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
}

export function parseExcludePatternsText(text: string): ReadonlyArray<string> {
  const seen = new Set<string>()
  const result: string[] = []

  for (const line of text.split(/\r?\n/)) {
    const normalized = normalizePattern(line)
    if (normalized.length > 0 && !seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }

  return result
}

export function formatExcludePatternsText(
  patterns: ReadonlyArray<string>
): string {
  return patterns.join('\n')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function globToRegExp(pattern: string): RegExp {
  const regexStr = pattern
    .split(/(\*|\?)/)
    .map(part => {
      if (part === '*') {
        return '.*'
      }
      if (part === '?') {
        return '.'
      }
      return escapeRegExp(part)
    })
    .join('')
  return new RegExp(`^${regexStr}$`, 'i')
}

export function matchesExcludePattern(
  filePath: string,
  rawPattern: string
): boolean {
  const pattern = normalizePattern(rawPattern)
  if (pattern.length === 0) {
    return false
  }

  const normalizedPath = filePath.replace(/\\/g, '/').replace(/^\/+/, '')

  if (pattern.includes('*') || pattern.includes('?')) {
    const regex = globToRegExp(pattern)
    if (pattern.includes('/')) {
      return regex.test(normalizedPath)
    }
    return normalizedPath.split('/').some(segment => regex.test(segment))
  }

  if (pattern.includes('/')) {
    return (
      normalizedPath === pattern || normalizedPath.startsWith(`${pattern}/`)
    )
  }

  const segments = normalizedPath.split('/')
  if (segments.includes(pattern)) {
    return true
  }

  if (pattern.startsWith('.')) {
    const fileName = segments[segments.length - 1]
    if (
      fileName !== undefined &&
      fileName.length > pattern.length &&
      fileName.toLowerCase().endsWith(pattern.toLowerCase())
    ) {
      return true
    }
  }

  return false
}

export function matchesExcludePatterns(
  filePath: string,
  patterns: ReadonlyArray<string>
): boolean {
  return patterns.some(pattern => matchesExcludePattern(filePath, pattern))
}

export function getDefaultExcludeEnabled(): boolean {
  return getBoolean(defaultExcludeEnabledKey, DefaultExcludeEnabledDefault)
}

export function setDefaultExcludeEnabled(enabled: boolean): void {
  setBoolean(defaultExcludeEnabledKey, enabled)
}

export function getDefaultExcludePatterns(): ReadonlyArray<string> {
  try {
    const raw = localStorage.getItem(defaultExcludePatternsKey)
    if (raw === null) {
      return DefaultExcludePatterns
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return DefaultExcludePatterns
    }
    const valid = parsed
      .filter((item): item is string => typeof item === 'string')
      .map(normalizePattern)
      .filter(item => item.length > 0)
    return valid
  } catch {
    return DefaultExcludePatterns
  }
}

export function setDefaultExcludePatterns(
  patterns: ReadonlyArray<string>
): void {
  try {
    localStorage.setItem(defaultExcludePatternsKey, JSON.stringify(patterns))
  } catch (e) {
    log.warn('Failed to store default exclude patterns in localStorage', e)
  }
}
