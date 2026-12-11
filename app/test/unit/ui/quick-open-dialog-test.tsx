import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'
import { QuickOpenDialog } from '../../../src/ui/quick-open/quick-open-dialog'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import { Repository } from '../../../src/models/repository'
import { Dispatcher } from '../../../src/ui/dispatcher'

describe('QuickOpenDialog component', () => {
  const repoA = new Repository('/repos/alpha', 1, null, false)
  const repoB = new Repository('/repos/beta', 2, null, false)

  function createMockDispatcher(calls: {
    selected?: Repository
    addedHistory: string[]
    removedHistory: string[]
  }): Dispatcher {
    return {
      selectRepository: (repo: Repository) => {
        calls.selected = repo
      },
      addRepositorySearchHistory: async (query: string) => {
        calls.addedHistory.push(query)
      },
      removeRepositorySearchHistoryItem: async (query: string) => {
        calls.removedHistory.push(query)
      },
    } as unknown as Dispatcher
  }

  it('shows recent search history and repositories and supports Tab fill', () => {
    const calls: {
      selected?: Repository
      addedHistory: string[]
      removedHistory: string[]
    } = { addedHistory: [], removedHistory: [] }
    const dispatcher = createMockDispatcher(calls)

    render(
      <QuickOpenDialog
        repositories={[repoA, repoB]}
        recentRepositories={[1]}
        selectedRepository={repoA}
        repositorySearchHistory={['beta']}
        branches={[]}
        currentBranch={null}
        isRepositoryListDocked={false}
        dispatcher={dispatcher}
        onDismissed={() => {}}
        onOpenSearchInFiles={() => {}}
        onToggleDockRepositoryList={() => {}}
      />
    )

    const input = screen.getByLabelText('Quick Open input') as HTMLInputElement
    assert.ok(screen.getByText('Recent search'))
    assert.ok(screen.getByText('alpha'))

    // First item is history 'beta'; Tab fills the input
    fireEvent.keyDown(input, { key: 'Tab' })
    assert.equal(input.value, 'beta')
  })

  it('selects matching repository on Enter and records search history', () => {
    const calls: {
      selected?: Repository
      addedHistory: string[]
      removedHistory: string[]
    } = { addedHistory: [], removedHistory: [] }
    const dispatcher = createMockDispatcher(calls)
    let dismissed = false

    render(
      <QuickOpenDialog
        repositories={[repoA, repoB]}
        recentRepositories={[1]}
        selectedRepository={repoA}
        repositorySearchHistory={[]}
        branches={[]}
        currentBranch={null}
        isRepositoryListDocked={false}
        dispatcher={dispatcher}
        onDismissed={() => {
          dismissed = true
        }}
        onOpenSearchInFiles={() => {}}
        onToggleDockRepositoryList={() => {}}
      />
    )

    const input = screen.getByLabelText('Quick Open input')
    fireEvent.change(input, { target: { value: 'beta' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    assert.equal(dismissed, true)
    assert.equal(calls.selected?.id, repoB.id)
    assert.deepEqual(calls.addedHistory, ['beta'])
  })

  it('switches to command mode with > prefix and jumps to Search in Files', () => {
    const calls: {
      selected?: Repository
      addedHistory: string[]
      removedHistory: string[]
    } = { addedHistory: [], removedHistory: [] }
    const dispatcher = createMockDispatcher(calls)
    let openedSearchInFiles = false

    render(
      <QuickOpenDialog
        repositories={[repoA]}
        recentRepositories={[1]}
        selectedRepository={repoA}
        repositorySearchHistory={[]}
        branches={[]}
        currentBranch={null}
        isRepositoryListDocked={false}
        dispatcher={dispatcher}
        onDismissed={() => {}}
        onOpenSearchInFiles={() => {
          openedSearchInFiles = true
        }}
        onToggleDockRepositoryList={() => {}}
      />
    )

    const input = screen.getByLabelText('Quick Open input')
    fireEvent.change(input, { target: { value: '>Search in Files' } })
    assert.ok(screen.getByText('Search in Files'))

    fireEvent.keyDown(input, { key: 'Enter' })
    assert.equal(openedSearchInFiles, true)
  })
})
