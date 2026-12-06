import assert from 'node:assert'
import { after, before, beforeEach, describe, it, mock } from 'node:test'
import type { AppStore } from '../../../src/lib/stores/app-store'
import type { TestStatsDatabase } from '../../helpers/databases/test-stats-database'

describe('AppStore repository search history', () => {
  let appStore: AppStore
  let statsDb: TestStatsDatabase | undefined

  after(() => {
    statsDb?.close()
    mock.restoreAll()
  })

  before(async () => {
    mock.module('../../../src/ui/main-process-proxy', {
      namedExports: {
        ...(await import('../../../src/ui/main-process-proxy')),
        getAppMenu: () => {},
      },
    })
    const { AppStore } = await import('../../../src/lib/stores/app-store')
    const { AliveStore } = await import('../../../src/lib/stores/alive-store')
    const { CopilotStore } = await import(
      '../../../src/lib/stores/copilot-store'
    )
    const { NotificationsStore } = await import(
      '../../../src/lib/stores/notifications-store'
    )
    const { PullRequestCoordinator } = await import(
      '../../../src/lib/stores/pull-request-coordinator'
    )
    const { createTestStores } = await import(
      '../../helpers/app-store-test-harness'
    )
    const { StatsStore } = await import('../../../src/lib/stats')
    const { TestStatsDatabase } = await import(
      '../../helpers/databases/test-stats-database'
    )
    const { TestActivityMonitor } = await import(
      '../../helpers/test-activity-monitor'
    )
    const { fakePost } = await import('../../fake-stats-post')
    mock.method(window, 'setTimeout', () => 0)
    mock.method(window, 'addEventListener', () => {})

    const stores = createTestStores()
    statsDb = new TestStatsDatabase()
    await statsDb.reset()
    const statsStore = new StatsStore(
      statsDb,
      new TestActivityMonitor(),
      fakePost
    )
    const pullRequestCoordinator = new PullRequestCoordinator(
      stores.pullRequestStore,
      stores.repositoriesStore
    )
    const notificationsStore = new NotificationsStore(
      stores.accountsStore,
      new AliveStore(stores.accountsStore),
      pullRequestCoordinator,
      statsStore,
      stores.repositoriesStore
    )
    appStore = new AppStore(
      stores.gitHubUserStore,
      stores.cloningRepositoriesStore,
      stores.issuesStore,
      statsStore,
      stores.signInStore,
      stores.accountsStore,
      stores.repositoriesStore,
      pullRequestCoordinator,
      stores.repositoryStateCache,
      stores.apiRepositoriesStore,
      notificationsStore,
      new CopilotStore(stores.accountsStore)
    )
  })

  beforeEach(async () => {
    await appStore._clearRepositorySearchHistory()
  })

  it('adds trimmed queries, deduplicates, and moves recent to front', async () => {
    await appStore._addRepositorySearchHistory('  gobgp  ')
    await appStore._addRepositorySearchHistory('docker')
    await appStore._addRepositorySearchHistory('gobgp')

    assert.deepEqual(appStore.getState().repositorySearchHistory, [
      'gobgp',
      'docker',
    ])
  })

  it('ignores empty or whitespace-only queries', async () => {
    await appStore._addRepositorySearchHistory('')
    await appStore._addRepositorySearchHistory('   ')

    assert.deepEqual(appStore.getState().repositorySearchHistory, [])
  })

  it('caps history at 10 items', async () => {
    for (let i = 1; i <= 12; i++) {
      await appStore._addRepositorySearchHistory(`repo-${i}`)
    }

    const history = appStore.getState().repositorySearchHistory
    assert.equal(history.length, 10)
    assert.equal(history[0], 'repo-12')
    assert.equal(history[9], 'repo-3')
  })

  it('removes a single item from history', async () => {
    await appStore._addRepositorySearchHistory('alpha')
    await appStore._addRepositorySearchHistory('beta')
    await appStore._removeRepositorySearchHistoryItem('alpha')

    assert.deepEqual(appStore.getState().repositorySearchHistory, ['beta'])
  })

  it('clears all history items', async () => {
    await appStore._addRepositorySearchHistory('alpha')
    await appStore._addRepositorySearchHistory('beta')
    await appStore._clearRepositorySearchHistory()

    assert.deepEqual(appStore.getState().repositorySearchHistory, [])
  })
})
