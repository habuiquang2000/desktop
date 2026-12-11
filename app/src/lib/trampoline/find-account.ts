import memoizeOne from 'memoize-one'
import { getHTMLURL } from '../api'
import { getGenericPassword, getGenericUsername } from '../generic-git-auth'
import { AccountsStore } from '../stores'
import { urlWithoutCredentials } from './url-without-credentials'
import { Account } from '../../models/account'

/**
 * When we're asked for credentials we're typically first asked for the username
 * immediately followed by the password. We memoize the getGenericPassword call
 * such that we only call it once per endpoint/login pair. Since we include the
 * trampoline token in the invalidation key we'll only call it once per
 * trampoline session.
 */
const memoizedGetGenericPassword = memoizeOne(
  (_trampolineToken: string, endpoint: string, login: string) =>
    getGenericPassword(endpoint, login)
)

export async function findGitHubTrampolineAccount(
  accountsStore: Pick<AccountsStore, 'getAll'>,
  remoteUrl: string
): Promise<Account | undefined> {
  const accounts = await accountsStore.getAll()
  const parsedUrl = new URL(remoteUrl)
  return accounts.find(
    a => new URL(getHTMLURL(a.endpoint)).origin === parsedUrl.origin
  )
}

export async function findGenericTrampolineAccount(
  trampolineToken: string,
  remoteUrl: string
) {
  const parsedUrl = new URL(remoteUrl)
  const endpoint = urlWithoutCredentials(remoteUrl)
  const candidateEndpoints = Array.from(
    new Set([endpoint, parsedUrl.origin, `${parsedUrl.origin}/`])
  )

  let login: string | null =
    parsedUrl.username === '' ? null : parsedUrl.username
  let matchedEndpoint = endpoint

  if (login === null) {
    for (const candidate of candidateEndpoints) {
      const storedLogin = getGenericUsername(candidate)
      if (storedLogin) {
        login = storedLogin
        matchedEndpoint = candidate
        break
      }
    }
  }

  if (!login) {
    return undefined
  }

  const endpointsToCheck = Array.from(
    new Set([matchedEndpoint, ...candidateEndpoints])
  )

  let token: string | null = null
  for (const candidate of endpointsToCheck) {
    token = await memoizedGetGenericPassword(trampolineToken, candidate, login)
    if (token) {
      matchedEndpoint = candidate
      break
    }
  }

  if (!token) {
    // We have a username but no password, that warrants a warning
    log.warn(`credential: generic password for ${remoteUrl} missing`)
    return undefined
  }

  return { login, endpoint: matchedEndpoint, token }
}
