import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'

import { Repository } from '../../../src/models/repository'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { ConfirmResetToRemoteDialog } from '../../../src/ui/reset/confirm-reset-to-remote'
import { fireEvent, render, screen } from '../../helpers/ui/render'

describe('ConfirmResetToRemoteDialog', () => {
  it('describes the destructive reset and confirms the requested remote branch', async () => {
    const repository = new Repository('/repo', 1, null, false)
    let resetCall: [Repository, string, string] | null = null
    let dismissed = false
    const dispatcher = {
      resetToRemote: async (...args: [Repository, string, string]) => {
        resetCall = args
      },
    } as unknown as Dispatcher

    render(
      <ConfirmResetToRemoteDialog
        dispatcher={dispatcher}
        repository={repository}
        remoteName="upstream"
        branchName="main"
        onDismissed={() => {
          dismissed = true
        }}
      />
    )

    assert.ok(screen.getByText(/local commits and changes/))
    assert.ok(screen.getByText('upstream/main'))
    fireEvent.click(
      screen.getByRole('button', { name: /Reset to Remote/i, hidden: true })
    )

    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(resetCall, [repository, 'upstream', 'main'])
    assert.equal(dismissed, true)
  })
})
