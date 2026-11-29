import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'

import { DropdownItemType } from '../../../src/ui/toolbar/push-pull-button'
import { PushPullButtonDropDown } from '../../../src/ui/toolbar/push-pull-button-dropdown'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import { Account } from '../../../src/models/account'
import { GitHubRepository } from '../../../src/models/github-repository'
import { Owner } from '../../../src/models/owner'
import { Repository } from '../../../src/models/repository'

const endpoint = 'https://api.github.com'
const personal = new Account('personal', endpoint, 'token', [], '', 1, '')
const work = new Account('work', endpoint, 'token', [], '', 2, '')
const elsewhere = new Account(
  'other',
  'https://enterprise.example.com/api/v3',
  'token',
  [],
  '',
  3,
  ''
)

function createGitHubRepository(login: string | null = null) {
  return new Repository(
    '/repository',
    1,
    new GitHubRepository('repository', new Owner('owner', endpoint, 1), 1),
    false,
    null,
    {},
    false,
    undefined,
    undefined,
    login
  )
}

describe('PushPullButtonDropDown', () => {
  it('renders all remote actions and invokes their handlers', () => {
    const actions: string[] = []
    render(
      <PushPullButtonDropDown
        itemTypes={[
          DropdownItemType.Fetch,
          DropdownItemType.FetchAndPull,
          DropdownItemType.MergeFromRemote,
          DropdownItemType.ResetToRemote,
        ]}
        remoteName="origin"
        askForConfirmationOnForcePush={true}
        fetch={() => actions.push('fetch')}
        fetchAndPull={() => actions.push('fetch-and-pull')}
        mergeFromRemote={() => actions.push('merge')}
        resetToRemote={() => actions.push('reset')}
        forcePushWithLease={() => actions.push('force-push')}
      />
    )

    for (const title of [
      'Fetch origin',
      'Fetch & Pull origin',
      'Merge from origin',
      'Reset to origin',
    ]) {
      assert.ok(screen.getByText(title))
    }

    assert.ok(screen.getByText(/Will overwrite local commits/))
    fireEvent.click(screen.getByText('Fetch origin'))
    fireEvent.click(screen.getByText('Fetch & Pull origin'))
    fireEvent.click(screen.getByText('Merge from origin'))
    fireEvent.click(screen.getByText('Reset to origin'))

    assert.deepEqual(actions, ['fetch', 'fetch-and-pull', 'merge', 'reset'])
  })

  it('renders force push warning when confirmation is disabled', () => {
    render(
      <PushPullButtonDropDown
        itemTypes={[DropdownItemType.ForcePush]}
        remoteName="origin"
        askForConfirmationOnForcePush={false}
        fetch={() => {}}
        fetchAndPull={() => {}}
        mergeFromRemote={() => {}}
        resetToRemote={() => {}}
        forcePushWithLease={() => {}}
      />
    )

    assert.ok(screen.getByText(/force push will rewrite history/i))
  })

  it('sets the default push account, checking the assigned account', () => {
    const chosen: Array<string | null> = []
    render(
      <PushPullButtonDropDown
        itemTypes={[DropdownItemType.Fetch]}
        remoteName="origin"
        askForConfirmationOnForcePush={true}
        fetch={() => {}}
        fetchAndPull={() => {}}
        mergeFromRemote={() => {}}
        resetToRemote={() => {}}
        forcePushWithLease={() => {}}
        repository={createGitHubRepository('personal')}
        accounts={[personal, work, elsewhere]}
        onSetDefaultAccount={login => chosen.push(login)}
      />
    )

    // Section header and the currently assigned account.
    assert.ok(screen.getByText('Default push account'))

    // Only accounts on the repository endpoint are offered.
    assert.ok(screen.getByText('@personal'))
    assert.ok(screen.getByText('@work'))
    assert.ok(screen.queryByText('@other') === null)

    // The assigned account is marked pressed.
    const assigned = screen.getByText('@personal').closest('button')
    assert.ok(assigned)
    assert.strictEqual(assigned.getAttribute('aria-pressed'), 'true')

    // Choosing another account sets it as the default push account.
    fireEvent.click(screen.getByText('@work'))
    assert.deepEqual(chosen, ['work'])

    // Clearing the assignment.
    fireEvent.click(screen.getByText('None (unassigned)'))
    assert.deepEqual(chosen, ['work', null])
  })

  it('shows a signed-out assigned account as disabled', () => {
    render(
      <PushPullButtonDropDown
        itemTypes={[DropdownItemType.Fetch]}
        remoteName="origin"
        askForConfirmationOnForcePush={true}
        fetch={() => {}}
        fetchAndPull={() => {}}
        mergeFromRemote={() => {}}
        resetToRemote={() => {}}
        forcePushWithLease={() => {}}
        repository={createGitHubRepository('personal')}
        accounts={[work]}
        onSetDefaultAccount={() => {}}
      />
    )

    const signedOut = screen.getByText('@personal').closest('button')
    assert.ok(signedOut)
    assert.strictEqual(signedOut.getAttribute('aria-pressed'), 'true')
    assert.strictEqual(signedOut.getAttribute('aria-disabled'), 'true')
  })
})
