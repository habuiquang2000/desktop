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
  readonly urlPlaceholder?: string
  readonly usernameHint: string
  readonly tokenHelpUrl?: string
}

export const GitLabPresetId = 'gitlab'
export const GitLabSelfManagedPresetId = 'gitlab-local'
export const GiteaSelfHostedPresetId = 'gitea-local'
export const CustomGitHostPresetId = 'custom'

export const GitHostPresets: ReadonlyArray<IGitHostPreset> = [
  {
    id: GitLabPresetId,
    name: 'GitLab',
    url: 'https://gitlab.com',
    urlPlaceholder: 'https://gitlab.com',
    usernameHint: 'GitLab username (or oauth2)',
    tokenHelpUrl:
      'https://docs.gitlab.com/ee/user/profile/personal_access_tokens.html',
  },
  {
    id: GitLabSelfManagedPresetId,
    name: 'GitLab (Self-Managed / Local)',
    url: '',
    urlPlaceholder: 'http://gitlab.local or https://gitlab.example.com',
    usernameHint: 'GitLab username (or oauth2)',
    tokenHelpUrl:
      'https://docs.gitlab.com/ee/user/profile/personal_access_tokens.html',
  },
  {
    id: 'bitbucket',
    name: 'Bitbucket',
    url: 'https://bitbucket.org',
    urlPlaceholder: 'https://bitbucket.org',
    usernameHint: 'Bitbucket username',
    tokenHelpUrl:
      'https://support.atlassian.com/bitbucket-cloud/docs/app-passwords/',
  },
  {
    id: 'codeberg',
    name: 'Codeberg',
    url: 'https://codeberg.org',
    urlPlaceholder: 'https://codeberg.org',
    usernameHint: 'Codeberg username',
    tokenHelpUrl: 'https://docs.codeberg.org/security/access-tokens/',
  },
  {
    id: 'gitea',
    name: 'Gitea',
    url: 'https://gitea.com',
    urlPlaceholder: 'https://gitea.com',
    usernameHint: 'Gitea username',
    tokenHelpUrl:
      'https://docs.gitea.com/development/api-usage#generating-and-listing-api-tokens',
  },
  {
    id: GiteaSelfHostedPresetId,
    name: 'Gitea / Forgejo (Self-Hosted / Local)',
    url: '',
    urlPlaceholder: 'http://git.local:3000 or https://git.example.com',
    usernameHint: 'Gitea / Forgejo username',
    tokenHelpUrl:
      'https://docs.gitea.com/development/api-usage#generating-and-listing-api-tokens',
  },
  {
    id: 'azure-devops',
    name: 'Azure DevOps',
    url: 'https://dev.azure.com',
    urlPlaceholder: 'https://dev.azure.com',
    usernameHint: 'Organization or username',
    tokenHelpUrl:
      'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate',
  },
  {
    id: CustomGitHostPresetId,
    name: 'Other Git server',
    url: '',
    urlPlaceholder: 'https://git.example.com or http://localhost:3000',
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
    const parsed = new URL(endpoint)
    const exactMatch = GitHostPresets.find(
      preset => preset.url.length > 0 && preset.url === parsed.origin
    )
    if (exactMatch !== undefined) {
      return exactMatch
    }

    const hostname = parsed.hostname.toLowerCase()
    if (hostname.includes('gitlab')) {
      return GitHostPresets.find(p => p.id === GitLabSelfManagedPresetId)
    }
    if (hostname.includes('gitea') || hostname.includes('forgejo')) {
      return GitHostPresets.find(p => p.id === GiteaSelfHostedPresetId)
    }

    return undefined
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

function isLikelyLocalHost(inputWithoutProtocol: string): boolean {
  const authority = inputWithoutProtocol.split('/')[0]?.toLowerCase() ?? ''
  const hostname = authority.startsWith('[')
    ? authority.slice(0, authority.indexOf(']') + 1)
    : authority.split(':')[0] ?? ''

  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.local')
  )
}

/**
 * Validate and normalize a third-party Git server URL to its origin
 * (e.g. `gitlab.com/group/repo` -> `https://gitlab.com`,
 * `gitlab.local:8080` -> `http://gitlab.local:8080`).
 */
export function normalizeGenericGitEndpoint(input: string): string {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    throw new Error('Please enter a Git server URL.')
  }

  const hasProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed)
  const withProtocol = hasProtocol
    ? trimmed
    : `${isLikelyLocalHost(trimmed) ? 'http' : 'https'}://${trimmed}`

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

function basicAuthHeader(username: string, password: string) {
  return `Basic ${btoa(
    unescape(encodeURIComponent(`${username}:${password}`))
  )}`
}

/**
 * Check that the given credentials are accepted by the Git host before they
 * are saved. Uses the host's REST API where one is known (GitLab, Gitea /
 * Forgejo, Bitbucket) and otherwise probes the server address with HTTP Basic
 * auth. Throws a descriptive error when the credentials are rejected or the
 * server cannot be reached.
 */
export async function verifyGenericGitCredentials(
  endpoint: string,
  username: string,
  password: string
): Promise<void> {
  const hostname = new URL(endpoint).hostname.toLowerCase()
  let url = endpoint
  let headers: Record<string, string> = {
    Authorization: basicAuthHeader(username, password),
  }

  if (hostname.includes('gitlab')) {
    url = `${endpoint}/api/v4/user`
    headers = { Authorization: `Bearer ${password}` }
  } else if (
    hostname === 'codeberg.org' ||
    hostname.includes('gitea') ||
    hostname.includes('forgejo')
  ) {
    url = `${endpoint}/api/v1/user`
  } else if (hostname === 'bitbucket.org') {
    url = 'https://api.bitbucket.org/2.0/user'
  }

  let response: Response
  try {
    response = await fetch(url, { headers })
  } catch {
    throw new Error(
      `Could not reach ${endpoint}. Check the server address and your connection.`
    )
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error(
      'The Git host rejected these credentials. Check the username and token.'
    )
  }
  if (response.status >= 500) {
    throw new Error(
      `The Git host returned ${response.status} ${response.statusText}`
    )
  }
}
