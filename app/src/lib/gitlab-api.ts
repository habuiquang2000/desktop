import { getKeyForEndpoint } from './auth'
import { TokenStore } from './stores/token-store'

/** The subset of a GitLab project we need to list and clone it. */
export interface IGitLabProject {
  readonly id: number
  readonly name: string
  readonly pathWithNamespace: string
  readonly httpUrlToRepo: string
  readonly webUrl: string
  readonly private: boolean
}

/** Maximum number of pages (of 100 projects) to request. */
const MaxPages = 10

/** Convert a raw GitLab `/projects` response into project summaries. */
export function parseGitLabProjects(
  json: unknown
): ReadonlyArray<IGitLabProject> {
  if (!Array.isArray(json)) {
    return []
  }

  const projects: IGitLabProject[] = []
  for (const p of json) {
    if (
      p !== null &&
      typeof p === 'object' &&
      typeof p.id === 'number' &&
      typeof p.path_with_namespace === 'string' &&
      typeof p.http_url_to_repo === 'string'
    ) {
      projects.push({
        id: p.id,
        name: typeof p.name === 'string' ? p.name : p.path_with_namespace,
        pathWithNamespace: p.path_with_namespace,
        httpUrlToRepo: p.http_url_to_repo,
        webUrl: typeof p.web_url === 'string' ? p.web_url : '',
        private: p.visibility !== undefined && p.visibility !== 'public',
      })
    }
  }
  return projects
}

/** Filter projects by a case-insensitive substring of their full path. */
export function filterGitLabProjects(
  projects: ReadonlyArray<IGitLabProject>,
  query: string
): ReadonlyArray<IGitLabProject> {
  const q = query.trim().toLowerCase()
  return q.length === 0
    ? projects
    : projects.filter(p => p.pathWithNamespace.toLowerCase().includes(q))
}

/**
 * Fetch the projects the user is a member of on a GitLab server, using the
 * token stored when signing in to that server.
 */
export async function fetchGitLabProjects(
  endpoint: string,
  username: string
): Promise<ReadonlyArray<IGitLabProject>> {
  const token = await TokenStore.getItem(getKeyForEndpoint(endpoint), username)
  if (token === null) {
    throw new Error(
      `No saved token for ${username} on ${endpoint}. Sign in again.`
    )
  }

  const projects: IGitLabProject[] = []
  let page: string | null = '1'

  for (let i = 0; i < MaxPages && page; i++) {
    const response: Response = await fetch(
      `${endpoint}/api/v4/projects?membership=true&simple=true&order_by=last_activity_at&per_page=100&page=${page}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )

    if (response.status === 401) {
      throw new Error('GitLab rejected the saved token. Sign in again.')
    }
    if (!response.ok) {
      throw new Error(
        `GitLab returned ${response.status} ${response.statusText}`
      )
    }

    projects.push(...parseGitLabProjects(await response.json()))
    page = response.headers.get('x-next-page') || null
  }

  return projects
}

/** The GitLab user a saved token authenticates as. */
export interface IGitLabUser {
  readonly username: string
  readonly name: string
  readonly avatarUrl: string | null
}

/** Convert a raw GitLab `/user` response into a user summary. */
export function parseGitLabUser(json: unknown): IGitLabUser | null {
  if (json === null || typeof json !== 'object') {
    return null
  }
  const u = json as Record<string, unknown>
  if (typeof u.username !== 'string') {
    return null
  }
  return {
    username: u.username,
    name: typeof u.name === 'string' ? u.name : u.username,
    avatarUrl: typeof u.avatar_url === 'string' ? u.avatar_url : null,
  }
}

/** Whether the endpoint looks like a GitLab server. */
export function isGitLabEndpoint(endpoint: string): boolean {
  try {
    return new URL(endpoint).hostname.toLowerCase().includes('gitlab')
  } catch {
    return false
  }
}

/**
 * Check the saved token for a GitLab account is still valid and return the
 * user it belongs to. Throws a descriptive error otherwise.
 */
export async function verifyGitLabAccount(
  endpoint: string,
  username: string
): Promise<IGitLabUser> {
  const token = await TokenStore.getItem(getKeyForEndpoint(endpoint), username)
  if (token === null) {
    throw new Error('No saved token. Update the token to continue.')
  }

  const response = await fetch(`${endpoint}/api/v4/user`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (response.status === 401) {
    throw new Error('GitLab rejected the saved token. Update the token.')
  }
  if (!response.ok) {
    throw new Error(`GitLab returned ${response.status} ${response.statusText}`)
  }

  const user = parseGitLabUser(await response.json())
  if (user === null) {
    throw new Error('Unexpected response from GitLab.')
  }
  return user
}
