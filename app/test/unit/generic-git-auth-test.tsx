import assert from 'node:assert'
import { afterEach, describe, it } from 'node:test'
import * as React from 'react'
import {
  deleteGenericCredential,
  findGitHostPreset,
  genericGitAuthUsernameKeyPrefix,
  getFriendlyGenericHostName,
  GitLabSelfManagedPresetId,
  listGenericGitAccounts,
  normalizeGenericGitEndpoint,
  setGenericCredential,
} from '../../src/lib/generic-git-auth'
import { findGenericTrampolineAccount } from '../../src/lib/trampoline/find-account'
import { GenericGitAccountSignIn } from '../../src/ui/generic-git-auth'
import { fireEvent, render, screen } from '../helpers/ui/render'

describe('generic-git-auth', () => {
  afterEach(() => {
    localStorage.clear()
  })

  it('normalizes valid third-party Git server URLs to their origin', () => {
    assert.strictEqual(
      normalizeGenericGitEndpoint('gitlab.com'),
      'https://gitlab.com'
    )
    assert.strictEqual(
      normalizeGenericGitEndpoint('https://gitlab.com/my-org/my-repo.git'),
      'https://gitlab.com'
    )
    assert.strictEqual(
      normalizeGenericGitEndpoint('http://git.local:3000/user/repo'),
      'http://git.local:3000'
    )
    assert.strictEqual(
      normalizeGenericGitEndpoint('localhost:8080'),
      'http://localhost:8080'
    )
    assert.strictEqual(
      normalizeGenericGitEndpoint('gitlab.local:8929/team/repo'),
      'http://gitlab.local:8929'
    )
    assert.strictEqual(
      normalizeGenericGitEndpoint('https://gitlab.local'),
      'https://gitlab.local'
    )
    assert.throws(() => normalizeGenericGitEndpoint(''))
    assert.throws(() => normalizeGenericGitEndpoint('ssh://gitlab.com'))
  })

  it('identifies known presets and friendly host names', () => {
    assert.strictEqual(findGitHostPreset('https://gitlab.com')?.name, 'GitLab')
    assert.strictEqual(
      findGitHostPreset('http://gitlab.local:8080')?.id,
      GitLabSelfManagedPresetId
    )
    assert.strictEqual(
      getFriendlyGenericHostName('http://gitlab.local:8080'),
      'GitLab (Self-Managed / Local)'
    )
    assert.strictEqual(
      getFriendlyGenericHostName('https://bitbucket.org'),
      'Bitbucket'
    )
    assert.strictEqual(
      getFriendlyGenericHostName('https://git.company.com:8443'),
      'git.company.com:8443'
    )
  })

  it('lists saved generic Git accounts from localStorage', () => {
    localStorage.setItem(
      `${genericGitAuthUsernameKeyPrefix}https://gitlab.com`,
      'alice'
    )
    localStorage.setItem(
      `${genericGitAuthUsernameKeyPrefix}https://bitbucket.org`,
      'bob'
    )
    localStorage.setItem('unrelated-key', 'ignored')

    assert.deepStrictEqual(listGenericGitAccounts(), [
      { endpoint: 'https://bitbucket.org', username: 'bob' },
      { endpoint: 'https://gitlab.com', username: 'alice' },
    ])
  })

  it('matches origin-level credentials when Git requests a repository URL', async () => {
    await setGenericCredential('https://gitlab.com', 'alice', 'glpat-secret')
    try {
      const account = await findGenericTrampolineAccount(
        'trampoline-token-1',
        'https://gitlab.com/my-group/my-project.git'
      )
      assert.deepStrictEqual(account, {
        login: 'alice',
        endpoint: 'https://gitlab.com',
        token: 'glpat-secret',
      })
    } finally {
      await deleteGenericCredential('https://gitlab.com', 'alice')
    }
  })

  it('allows selecting a provider preset and saving credentials in GenericGitAccountSignIn', async () => {
    const saved: Array<{
      endpoint: string
      username: string
      password: string
    }> = []
    let dismissed = 0

    render(
      <GenericGitAccountSignIn
        onSave={async (endpoint, username, password) => {
          saved.push({ endpoint, username, password })
        }}
        onDismiss={() => {
          dismissed++
        }}
      />
    )

    const hostSelect = screen.getByLabelText('Git host') as HTMLSelectElement
    assert.strictEqual(hostSelect.value, 'gitlab')

    fireEvent.change(hostSelect, { target: { value: 'bitbucket' } })
    const serverInput = screen.getByLabelText(
      'Server address'
    ) as HTMLInputElement
    assert.strictEqual(serverInput.value, 'https://bitbucket.org')

    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'alice' },
    })
    fireEvent.change(
      screen.getByLabelText('Personal Access Token / Password'),
      {
        target: { value: 'app-password-123' },
      }
    )

    fireEvent.click(
      screen.getByRole('button', { name: /sign in/i, hidden: true })
    )

    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepStrictEqual(saved, [
      {
        endpoint: 'https://bitbucket.org',
        username: 'alice',
        password: 'app-password-123',
      },
    ])
    assert.strictEqual(dismissed, 1)
  })
})
