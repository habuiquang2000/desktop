import { getKeyForEndpoint } from './auth'
import { TokenStore } from './stores/token-store'

export const genericGitAuthUsernameKeyPrefix = 'genericGitAuth/username/'

export interface IGenericGitAccountSummary {
  readonly endpoint: string
  readonly username: string
}

export interface IGitHostPreset {
  readonly id: string
  readonly name: string
  readonly url: string
  readonly usernameHint: string
  readonly tokenHelpUrl?: string
}

export const CustomGitHostPresetId = 'custom'

export const GitHostPresets: ReadonlyArray<IGitHostPreset> = [
  {
    id: 'gitlab',
    name: 'GitLab',
    url: 'https://gitlab.com',
    usernameHint: 'GitLab username (or oauth2)',
    tokenHelpUrl:
      'https://docs.gitlab.com/ee/user/profile/personal_access_tokens.html',
  },
  {
    id: 'bitbucket',
    name: 'Bitbucket',
    url: 'https://bitbucket.org',
    usernameHint: 'Bitbucket username',
    tokenHelpUrl:
      'https://support.atlassian.com/bitbucket-cloud/docs/app-passwords/',
  },
  {
    id: 'codeberg',
    name: 'Codeberg',
    url: 'https://codeberg.org',
    usernameHint: 'Codeberg username',
    tokenHelpUrl: 'https://docs.codeberg.org/security/access-tokens/',
  },
  {
    id: 'gitea',
    name: 'Gitea',
    url: 'https://gitea.com',
    usernameHint: 'Gitea username',
  },
  {
    id: 'azure-devops',
    name: 'Azure DevOps',
    url: 'https://dev.azure.com',
    usernameHint: 'Organization or username',
    tokenHelpUrl:
      'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate',
  },
  {
    id: CustomGitHostPresetId,
    name: 'Other Git server',
    url: '',
    usernameHint: 'Username',
  },
]

/**
 * Find the built-in host preset matching a generic Git endpoint, if any.
 */
export function findGitHostPreset(
  endpoint: string
): IGitHostPreset | undefined {
  try {
    const origin = new URL(endpoint).origin
    return GitHostPresets.find(preset => preset.url === origin)
  } catch {
    return undefined
  }
}

/**
 * Return a human-readable host name for a generic Git endpoint.
 */
export function getFriendlyGenericHostName(endpoint: string): string {
  const preset = findGitHostPreset(endpoint)
  if (preset !== undefined) {
    return preset.name
  }

  try {
    return new URL(endpoint).host
  } catch {
    return endpoint
  }
}

/**
 * Validate and normalize a third-party Git server URL to its origin
 * (e.g. `gitlab.com/group/repo` -> `https://gitlab.com`).
 */
export function normalizeGenericGitEndpoint(input: string): string {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    throw new Error('Please enter a Git server URL.')
  }

  const withProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  let parsed: URL
  try {
    parsed = new URL(withProtocol)
  } catch {
    throw new Error(
      'The Git server address does not appear to be a valid URL. Try something like https://gitlab.com.'
    )
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(
      'Unsupported protocol. Only https:// and http:// URLs are supported.'
    )
  }

  if (parsed.hostname.length === 0) {
    throw new Error(
      'The Git server address does not appear to be a valid URL. Try something like https://gitlab.com.'
    )
  }

  return parsed.origin
}

/**
 * List all saved generic (non-GitHub) Git accounts from local storage.
 */
export function listGenericGitAccounts(): ReadonlyArray<IGenericGitAccountSummary> {
  if (typeof localStorage === 'undefined') {
    return []
  }

  const accounts: IGenericGitAccountSummary[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key === null || !key.startsWith(genericGitAuthUsernameKeyPrefix)) {
      continue
    }

    const endpoint = key.slice(genericGitAuthUsernameKeyPrefix.length)
    const username = localStorage.getItem(key)
    if (endpoint.length === 0 || username === null || username.length === 0) {
      continue
    }

    accounts.push({ endpoint, username })
  }

  return accounts.sort(
    (a, b) =>
      a.endpoint.localeCompare(b.endpoint) ||
      a.username.localeCompare(b.username)
  )
}

function getKeyForUsername(endpoint: string): string {
  return `${genericGitAuthUsernameKeyPrefix}${endpoint}`
}

/** Get the username for the host. */
export function getGenericUsername(endpoint: string): string | null {
  const key = getKeyForUsername(endpoint)
  return localStorage.getItem(key)
}

/** Set the username for the host. */
export function setGenericUsername(endpoint: string, username: string) {
  const key = getKeyForUsername(endpoint)
  return localStorage.setItem(key, username)
}

/** Set the password for the username and host. */
export function setGenericPassword(
  endpoint: string,
  username: string,
  password: string
): Promise<void> {
  const key = getKeyForEndpoint(endpoint)
  return TokenStore.setItem(key, username, password)
}

export function setGenericCredential(
  endpoint: string,
  username: string,
  password: string
) {
  setGenericUsername(endpoint, username)
  return setGenericPassword(endpoint, username, password)
}

/** Get the password for the given username and host. */
export const getGenericPassword = (endpoint: string, username: string) =>
  TokenStore.getItem(getKeyForEndpoint(endpoint), username)

/** Delete a generic credential */
export function deleteGenericCredential(endpoint: string, username: string) {
  localStorage.removeItem(getKeyForUsername(endpoint))
  return TokenStore.deleteItem(getKeyForEndpoint(endpoint), username)
}
