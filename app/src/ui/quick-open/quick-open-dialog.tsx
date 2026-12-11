import * as React from 'react'
import classNames from 'classnames'
import { Repository } from '../../models/repository'
import { CloningRepository } from '../../models/cloning-repository'
import { Branch } from '../../models/branch'
import { Dispatcher } from '../dispatcher'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { OcticonSymbol } from '../octicons/octicons.generated'
import { RepositorySectionTab } from '../../lib/app-state'
import { PopupType } from '../../models/popup'
import { FetchType } from '../../models/fetch'

type Repositoryish = Repository | CloningRepository

export interface IQuickOpenCommand {
  readonly id: string
  readonly label: string
  readonly description?: string
  readonly shortcut?: string
  readonly icon: OcticonSymbol
  readonly requiresRepository?: boolean
  readonly execute: () => void
}

type QuickOpenItem =
  | {
      readonly kind: 'history'
      readonly id: string
      readonly query: string
    }
  | {
      readonly kind: 'repository'
      readonly id: string
      readonly repository: Repositoryish
      readonly isRecent: boolean
      readonly isCurrent: boolean
    }
  | {
      readonly kind: 'branch'
      readonly id: string
      readonly branch: Branch
      readonly isCurrent: boolean
    }
  | {
      readonly kind: 'command'
      readonly id: string
      readonly command: IQuickOpenCommand
    }
  | {
      readonly kind: 'search-in-files'
      readonly id: string
      readonly query: string
    }

interface IQuickOpenDialogProps {
  readonly repositories: ReadonlyArray<Repositoryish>
  readonly recentRepositories: ReadonlyArray<number>
  readonly selectedRepository: Repositoryish | null
  readonly repositorySearchHistory: ReadonlyArray<string>
  readonly branches: ReadonlyArray<Branch>
  readonly currentBranch: Branch | null
  readonly isRepositoryListDocked: boolean
  readonly dispatcher: Dispatcher
  readonly onDismissed: () => void
  readonly onOpenSearchInFiles: (initialQuery?: string) => void
  readonly onToggleDockRepositoryList: () => void
  readonly initialQuery?: string
}

interface IQuickOpenDialogState {
  readonly query: string
  readonly selectedIndex: number
}

function renderHighlightedText(
  text: string,
  needle: string
): React.ReactNode {
  const trimmed = needle.trim()
  if (trimmed.length === 0) {
    return text
  }

  const lowerText = text.toLowerCase()
  const lowerNeedle = trimmed.toLowerCase()
  const matchIdx = lowerText.indexOf(lowerNeedle)

  if (matchIdx === -1) {
    return text
  }

  const before = text.slice(0, matchIdx)
  const match = text.slice(matchIdx, matchIdx + trimmed.length)
  const after = text.slice(matchIdx + trimmed.length)

  return (
    <>
      {before}
      <mark className="quick-open-highlight">{match}</mark>
      {after}
    </>
  )
}

function getRepositoryDisplayName(repo: Repositoryish): string {
  if (repo instanceof Repository && repo.alias) {
    return `${repo.alias} (${repo.name})`
  }
  if (repo instanceof Repository && repo.gitHubRepository) {
    return repo.gitHubRepository.fullName
  }
  return repo.name
}

interface IQuickOpenRowProps {
  readonly item: QuickOpenItem
  readonly index: number
  readonly isSelected: boolean
  readonly needle: string
  readonly onActivate: (item: QuickOpenItem) => void
  readonly onHover: (index: number) => void
  readonly onRemoveHistory: (query: string) => void
}

class QuickOpenRow extends React.Component<IQuickOpenRowProps> {
  private onClick = () => {
    this.props.onActivate(this.props.item)
  }

  private onMouseEnter = () => {
    this.props.onHover(this.props.index)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onActivate(this.props.item)
    }
  }

  private onRemoveClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (this.props.item.kind === 'history') {
      this.props.onRemoveHistory(this.props.item.query)
    }
  }

  public render() {
    const { item, index, isSelected, needle } = this.props

    return (
      <div
        data-quick-open-index={index}
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        className={classNames('quick-open-item', { selected: isSelected })}
        onClick={this.onClick}
        onKeyDown={this.onKeyDown}
        onMouseEnter={this.onMouseEnter}
      >
        {this.renderInner(item, needle)}
      </div>
    )
  }

  private renderInner(item: QuickOpenItem, needle: string): React.ReactNode {
    switch (item.kind) {
      case 'history':
        return (
          <>
            <Octicon
              symbol={octicons.history}
              className="quick-open-item-icon"
            />
            <div className="quick-open-item-main">
              <span className="quick-open-item-title">
                {renderHighlightedText(item.query, needle)}
              </span>
              <span className="quick-open-item-subtitle">Recent search</span>
            </div>
            <span className="quick-open-item-badge">History</span>
            <button
              type="button"
              className="quick-open-item-remove"
              onClick={this.onRemoveClick}
              aria-label={`Remove ${item.query} from search history`}
            >
              <Octicon symbol={octicons.x} />
            </button>
          </>
        )
      case 'repository': {
        const displayName = getRepositoryDisplayName(item.repository)
        return (
          <>
            <Octicon symbol={octicons.repo} className="quick-open-item-icon" />
            <div className="quick-open-item-main">
              <span className="quick-open-item-title">
                {renderHighlightedText(displayName, needle)}
              </span>
              <span className="quick-open-item-subtitle">
                {renderHighlightedText(item.repository.path, needle)}
              </span>
            </div>
            {item.isCurrent ? (
              <span className="quick-open-item-badge current">Current</span>
            ) : item.isRecent ? (
              <span className="quick-open-item-badge">Recent</span>
            ) : null}
          </>
        )
      }
      case 'branch':
        return (
          <>
            <Octicon
              symbol={octicons.gitBranch}
              className="quick-open-item-icon"
            />
            <div className="quick-open-item-main">
              <span className="quick-open-item-title">
                {renderHighlightedText(item.branch.name, needle)}
              </span>
              <span className="quick-open-item-subtitle">Switch branch</span>
            </div>
            {item.isCurrent && (
              <span className="quick-open-item-badge current">Checked out</span>
            )}
          </>
        )
      case 'command':
        return (
          <>
            <Octicon
              symbol={item.command.icon}
              className="quick-open-item-icon"
            />
            <div className="quick-open-item-main">
              <span className="quick-open-item-title">
                {renderHighlightedText(item.command.label, needle)}
              </span>
              {item.command.description && (
                <span className="quick-open-item-subtitle">
                  {item.command.description}
                </span>
              )}
            </div>
            {item.command.shortcut && (
              <kbd className="quick-open-item-shortcut">
                {item.command.shortcut}
              </kbd>
            )}
          </>
        )
      case 'search-in-files':
        return (
          <>
            <Octicon
              symbol={octicons.search}
              className="quick-open-item-icon"
            />
            <div className="quick-open-item-main">
              <span className="quick-open-item-title">
                Search in files for "{item.query}"
              </span>
              <span className="quick-open-item-subtitle">
                Open VS Code-style file search in current repository
              </span>
            </div>
            <span className="quick-open-item-badge">Files</span>
          </>
        )
    }
  }
}

export class QuickOpenDialog extends React.Component<
  IQuickOpenDialogProps,
  IQuickOpenDialogState
> {
  private inputRef = React.createRef<HTMLInputElement>()
  private listRef = React.createRef<HTMLDivElement>()

  public constructor(props: IQuickOpenDialogProps) {
    super(props)
    this.state = {
      query: props.initialQuery ?? '',
      selectedIndex: 0,
    }
  }

  public componentDidMount() {
    this.inputRef.current?.focus()
    window.addEventListener('keydown', this.onWindowKeyDown, true)
  }

  public componentWillUnmount() {
    window.removeEventListener('keydown', this.onWindowKeyDown, true)
  }

  private onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.props.onDismissed()
    }
  }

  private getCommands(): ReadonlyArray<IQuickOpenCommand> {
    const {
      selectedRepository,
      dispatcher,
      onDismissed,
      onOpenSearchInFiles,
      onToggleDockRepositoryList,
      isRepositoryListDocked,
    } = this.props
    const activeRepo =
      selectedRepository instanceof Repository ? selectedRepository : null

    const commands: IQuickOpenCommand[] = [
      {
        id: 'search-in-files',
        label: 'Search in Files',
        description: 'Find text across repository files',
        shortcut: __DARWIN__ ? '⌘⌥F' : 'Ctrl+Alt+F',
        icon: octicons.search,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          onOpenSearchInFiles()
        },
      },
      {
        id: 'show-changes',
        label: 'View: Show Changes',
        shortcut: __DARWIN__ ? '⌘1' : 'Ctrl+1',
        icon: octicons.diff,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.changeRepositorySection(
              activeRepo,
              RepositorySectionTab.Changes
            )
          }
        },
      },
      {
        id: 'show-history',
        label: 'View: Show History',
        shortcut: __DARWIN__ ? '⌘2' : 'Ctrl+2',
        icon: octicons.history,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.changeRepositorySection(
              activeRepo,
              RepositorySectionTab.History
            )
          }
        },
      },
      {
        id: 'quick-search-scripts',
        label: 'Repository: Quick Search Command (Scripts)',
        shortcut: __DARWIN__ ? '⌘K' : 'Ctrl+K',
        icon: octicons.terminal,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.showQuickSearchCommand(activeRepo)
          }
        },
      },
      {
        id: 'fetch-repo',
        label: 'Repository: Fetch',
        shortcut: __DARWIN__ ? '⇧⌘T' : 'Ctrl+Shift+T',
        icon: octicons.sync,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.fetch(activeRepo, FetchType.UserInitiatedTask)
          }
        },
      },
      {
        id: 'pull-repo',
        label: 'Repository: Pull',
        shortcut: __DARWIN__ ? '⇧⌘P' : 'Ctrl+Shift+P',
        icon: octicons.repoPull,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.pull(activeRepo)
          }
        },
      },
      {
        id: 'push-repo',
        label: 'Repository: Push',
        shortcut: __DARWIN__ ? '⌘P' : 'Ctrl+P',
        icon: octicons.repoPush,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.push(activeRepo)
          }
        },
      },
      {
        id: 'create-branch',
        label: 'Branch: New Branch…',
        shortcut: __DARWIN__ ? '⇧⌘N' : 'Ctrl+Shift+N',
        icon: octicons.gitBranch,
        requiresRepository: true,
        execute: () => {
          onDismissed()
          if (activeRepo) {
            dispatcher.showPopup({
              type: PopupType.CreateBranch,
              repository: activeRepo,
            })
          }
        },
      },
      {
        id: 'toggle-dock-repo-list',
        label: isRepositoryListDocked
          ? 'View: Undock Repository List'
          : 'View: Dock Repository List to Sidebar',
        icon: octicons.pin,
        execute: () => {
          onDismissed()
          onToggleDockRepositoryList()
        },
      },
      {
        id: 'clone-repository',
        label: 'File: Clone Repository…',
        shortcut: __DARWIN__ ? '⇧⌘O' : 'Ctrl+Shift+O',
        icon: octicons.repoClone,
        execute: () => {
          onDismissed()
          dispatcher.showPopup({
            type: PopupType.CloneRepository,
            initialURL: null,
          })
        },
      },
      {
        id: 'add-local-repository',
        label: 'File: Add Local Repository…',
        shortcut: __DARWIN__ ? '⌘O' : 'Ctrl+O',
        icon: octicons.plus,
        execute: () => {
          onDismissed()
          dispatcher.showPopup({ type: PopupType.AddRepository })
        },
      },
    ]

    return commands.filter(cmd => !cmd.requiresRepository || activeRepo !== null)
  }

  private getItems(): ReadonlyArray<QuickOpenItem> {
    const {
      repositories,
      recentRepositories,
      selectedRepository,
      repositorySearchHistory,
      branches,
      currentBranch,
    } = this.props

    const rawQuery = this.state.query
    const trimmed = rawQuery.trim()
    const recentSet = new Set(recentRepositories)
    const activeRepo =
      selectedRepository instanceof Repository ? selectedRepository : null

    // Command mode: `>`
    if (trimmed.startsWith('>')) {
      const cmdQuery = trimmed.slice(1).trim().toLowerCase()
      const commands = this.getCommands().filter(cmd => {
        if (cmdQuery.length === 0) {
          return true
        }
        return (
          cmd.label.toLowerCase().includes(cmdQuery) ||
          (cmd.description?.toLowerCase().includes(cmdQuery) ?? false)
        )
      })
      return commands.map(command => ({
        kind: 'command' as const,
        id: `cmd:${command.id}`,
        command,
      }))
    }

    // Branch mode: `@`
    if (trimmed.startsWith('@')) {
      const branchQuery = trimmed.slice(1).trim().toLowerCase()
      const matchingBranches = branches
        .filter(b =>
          branchQuery.length === 0
            ? true
            : b.name.toLowerCase().includes(branchQuery)
        )
        .slice(0, 40)

      return matchingBranches.map(branch => ({
        kind: 'branch' as const,
        id: `branch:${branch.name}`,
        branch,
        isCurrent: currentBranch?.name === branch.name,
      }))
    }

    const items: QuickOpenItem[] = []
    const lowerQuery = trimmed.toLowerCase()

    // 1. Search history for quick choose
    const matchingHistory =
      lowerQuery.length === 0
        ? repositorySearchHistory.slice(0, 5)
        : repositorySearchHistory
            .filter(q => q.toLowerCase().includes(lowerQuery))
            .slice(0, 4)

    for (const q of matchingHistory) {
      items.push({
        kind: 'history',
        id: `history:${q}`,
        query: q,
      })
    }

    // 2. Repositories (prioritizing recent)
    const matchingRepos = repositories.filter(repo => {
      if (lowerQuery.length === 0) {
        return true
      }
      const displayName = getRepositoryDisplayName(repo).toLowerCase()
      const path = repo.path.toLowerCase()
      return displayName.includes(lowerQuery) || path.includes(lowerQuery)
    })

    const sortedRepos = [...matchingRepos].sort((a, b) => {
      const aRecent = recentSet.has(a.id) ? 0 : 1
      const bRecent = recentSet.has(b.id) ? 0 : 1
      if (aRecent !== bRecent) {
        return aRecent - bRecent
      }
      return getRepositoryDisplayName(a).localeCompare(
        getRepositoryDisplayName(b)
      )
    })

    for (const repo of sortedRepos.slice(0, 30)) {
      items.push({
        kind: 'repository',
        id: `repo:${repo.id}`,
        repository: repo,
        isRecent: recentSet.has(repo.id),
        isCurrent: selectedRepository?.id === repo.id,
      })
    }

    // 3. Matching branches when typing
    if (lowerQuery.length > 0 && activeRepo !== null) {
      const matchingBranches = branches
        .filter(b => b.name.toLowerCase().includes(lowerQuery))
        .slice(0, 8)
      for (const branch of matchingBranches) {
        items.push({
          kind: 'branch',
          id: `branch:${branch.name}`,
          branch,
          isCurrent: currentBranch?.name === branch.name,
        })
      }
    }

    // 4. Jump to Search in Files with current query
    if (lowerQuery.length > 0 && activeRepo !== null) {
      items.push({
        kind: 'search-in-files',
        id: `search-in-files:${trimmed}`,
        query: trimmed,
      })
    }

    return items
  }

  private onQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.setState({
      query: event.target.value,
      selectedIndex: 0,
    })
  }

  private scrollSelectedIntoView = () => {
    const container = this.listRef.current
    if (!container) {
      return
    }
    const el = container.querySelector<HTMLElement>(
      `[data-quick-open-index="${this.state.selectedIndex}"]`
    )
    if (el) {
      el.scrollIntoView({ block: 'nearest' })
    }
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const items = this.getItems()

    if (event.key === 'Escape') {
      event.preventDefault()
      this.props.onDismissed()
      return
    }

    if (items.length === 0) {
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      this.setState(
        prev => ({
          selectedIndex: (prev.selectedIndex + 1) % items.length,
        }),
        this.scrollSelectedIntoView
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      this.setState(
        prev => ({
          selectedIndex: (prev.selectedIndex - 1 + items.length) % items.length,
        }),
        this.scrollSelectedIntoView
      )
    } else if (event.key === 'Tab') {
      const selected = items[Math.min(this.state.selectedIndex, items.length - 1)]
      if (selected && selected.kind === 'history') {
        event.preventDefault()
        this.setState({ query: selected.query, selectedIndex: 0 })
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const selected = items[Math.min(this.state.selectedIndex, items.length - 1)]
      if (selected) {
        this.activateItem(selected)
      }
    }
  }

  private activateItem = (item: QuickOpenItem) => {
    const {
      dispatcher,
      onDismissed,
      selectedRepository,
      onOpenSearchInFiles,
    } = this.props
    const trimmed = this.state.query.trim()

    switch (item.kind) {
      case 'history':
        dispatcher.addRepositorySearchHistory(item.query)
        this.setState({ query: item.query, selectedIndex: 0 }, () => {
          this.inputRef.current?.focus()
        })
        return
      case 'repository':
        if (trimmed.length > 0 && !trimmed.startsWith('>') && !trimmed.startsWith('@')) {
          dispatcher.addRepositorySearchHistory(trimmed)
        }
        onDismissed()
        dispatcher.selectRepository(item.repository)
        return
      case 'branch':
        onDismissed()
        if (selectedRepository instanceof Repository) {
          dispatcher.checkoutBranch(selectedRepository, item.branch)
        }
        return
      case 'command':
        item.command.execute()
        return
      case 'search-in-files':
        onDismissed()
        onOpenSearchInFiles(item.query)
        return
    }
  }

  private onRemoveHistoryItem = (query: string) => {
    this.props.dispatcher.removeRepositorySearchHistoryItem(query)
  }

  private onHoverItem = (index: number) => {
    this.setState({ selectedIndex: index })
  }

  private onBackdropMouseDown = (
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    if (event.target === event.currentTarget) {
      this.props.onDismissed()
    }
  }

  private onClearQuery = () => {
    this.setState({ query: '', selectedIndex: 0 }, () => {
      this.inputRef.current?.focus()
    })
  }

  private getFilterNeedle(): string {
    const trimmed = this.state.query.trim()
    if (trimmed.startsWith('>') || trimmed.startsWith('@')) {
      return trimmed.slice(1).trim()
    }
    return trimmed
  }

  public render() {
    const items = this.getItems()
    const clampedIndex =
      items.length > 0 ? Math.min(this.state.selectedIndex, items.length - 1) : -1
    const needle = this.getFilterNeedle()

    return (
      <div
        className="quick-open-backdrop"
        onMouseDown={this.onBackdropMouseDown}
        role="presentation"
      >
        <div
          id="quick-open-dialog"
          className="quick-open-palette"
          role="dialog"
          aria-label="Quick Open"
        >
          <div className="quick-open-input-row">
            <Octicon symbol={octicons.search} className="quick-open-input-icon" />
            <input
              ref={this.inputRef}
              type="text"
              className="quick-open-input"
              placeholder="Search repositories, > commands, @ branches, or recent history…"
              value={this.state.query}
              onChange={this.onQueryChange}
              onKeyDown={this.onKeyDown}
              aria-label="Quick Open input"
            />
            {this.state.query.length > 0 && (
              <button
                type="button"
                className="quick-open-clear-button"
                onClick={this.onClearQuery}
                aria-label="Clear search"
              >
                <Octicon symbol={octicons.x} />
              </button>
            )}
          </div>

          <div
            ref={this.listRef}
            className="quick-open-results"
            role="listbox"
            aria-label="Quick Open results"
          >
            {items.length === 0 ? (
              <div className="quick-open-empty">No matching results</div>
            ) : (
              items.map((item, index) => (
                <QuickOpenRow
                  key={item.id}
                  item={item}
                  index={index}
                  isSelected={index === clampedIndex}
                  needle={needle}
                  onActivate={this.activateItem}
                  onHover={this.onHoverItem}
                  onRemoveHistory={this.onRemoveHistoryItem}
                />
              ))
            )}
          </div>

          <div className="quick-open-footer">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> navigate
            </span>
            <span>
              <kbd>Enter</kbd> open
            </span>
            <span>
              <kbd>Tab</kbd> fill history
            </span>
            <span>
              <kbd>&gt;</kbd> commands
            </span>
            <span>
              <kbd>@</kbd> branches
            </span>
            <span>
              <kbd>Esc</kbd> close
            </span>
          </div>
        </div>
      </div>
    )
  }
}
