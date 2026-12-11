import * as React from 'react'
import classNames from 'classnames'

import { commitGrammar, RepositoryListItem } from './repository-list-item'
import {
  groupRepositories,
  IRepositoryListItem,
  Repositoryish,
  RepositoryListGroup,
  getGroupKey,
} from './group-repositories'
import { IFilterListGroup } from '../lib/filter-list'
import { IMatches } from '../../lib/fuzzy-find'
import { ILocalRepositoryState, Repository } from '../../models/repository'
import { Account } from '../../models/account'
import { Dispatcher } from '../dispatcher'
import { Button } from '../lib/button'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { showContextualMenu, getMenuIcon } from '../../lib/menu-item'
import { IMenuItem } from '../../lib/menu-item'
import { PopupType } from '../../models/popup'
import { encodePathAsUrl } from '../../lib/path'
import { TooltippedContent } from '../lib/tooltipped-content'
import memoizeOne from 'memoize-one'
import { KeyboardShortcut } from '../keyboard-shortcut/keyboard-shortcut'
import { generateRepositoryListContextMenu } from '../repositories-list/repository-list-item-context-menu'
import { SectionFilterList } from '../lib/section-filter-list'
import { assertNever } from '../../lib/fatal-error'
import { IAheadBehind } from '../../models/branch'

const BlankSlateImage = encodePathAsUrl(__dirname, 'static/empty-no-repo.svg')

interface IRepositoriesListProps {
  readonly selectedRepository: Repositoryish | null
  readonly repositories: ReadonlyArray<Repositoryish>
  readonly recentRepositories: ReadonlyArray<number>

  /** A cache of the latest repository state values, keyed by the repository id */
  readonly localRepositoryStateLookup: ReadonlyMap<
    number,
    ILocalRepositoryState
  >

  /** Called when a repository has been selected. */
  readonly onSelectionChanged: (repository: Repositoryish) => void

  /** Whether the user has enabled the setting to confirm removing a repository from the app */
  readonly askForConfirmationOnRemoveRepository: boolean

  /** Called when the repository should be removed. */
  readonly onRemoveRepository: (repository: Repositoryish) => void

  /** Called when the repository should be shown in Finder/Explorer/File Manager. */
  readonly onShowRepository: (repository: Repositoryish) => void

  /** Called when the repository should be opened on GitHub in the default web browser. */
  readonly onViewOnGitHub: (repository: Repositoryish) => void

  /** Called when the repository should be shown in the shell. */
  readonly onOpenInShell: (repository: Repositoryish) => void

  /** Called when the repository should be opened in an external editor */
  readonly onOpenInExternalEditor: (repository: Repositoryish) => void

  /** The current external editor selected by the user */
  readonly externalEditorLabel?: string

  /** The label for the user's preferred shell. */
  readonly shellLabel?: string

  /** The callback to fire when the filter text has changed */
  readonly onFilterTextChanged: (text: string) => void

  /** The text entered by the user to filter their repository list */
  readonly filterText: string

  /** Recent search queries used in the repository filter */
  readonly repositorySearchHistory?: ReadonlyArray<string>

  /** The signed-in accounts, used to offer repository account choices. */
  readonly accounts: ReadonlyArray<Account>

  /** Called when the repository should be assigned to another account. */
  readonly onChangeRepositoryAccount: (
    repository: Repository,
    login: string
  ) => void

  /** Called when the repository's settings should be shown. */
  readonly onShowRepositorySettings: (repository: Repository) => void

  /** Whether the repository list is currently docked as a sidebar */
  readonly isDocked?: boolean

  /** Called when the user clicks the dock/undock button */
  readonly onToggleDock?: () => void

  readonly dispatcher: Dispatcher
}

interface IRepositoriesListState {
  readonly newRepositoryMenuExpanded: boolean
  readonly selectedItem: IRepositoryListItem | null
  readonly historyDropdownOpen: boolean
  readonly historySelectedIndex: number
}

const RowHeight = 29

/**
 * Iterate over all groups until a list item is found that matches
 * the id of the provided repository.
 */
function findMatchingListItem(
  groups: ReadonlyArray<
    IFilterListGroup<IRepositoryListItem, RepositoryListGroup>
  >,
  selectedRepository: Repositoryish | null
) {
  if (selectedRepository !== null) {
    for (const group of groups) {
      for (const item of group.items) {
        if (item.repository.id === selectedRepository.id) {
          return item
        }
      }
    }
  }

  return null
}

interface ISearchHistoryChipProps {
  readonly query: string
  readonly onSelect: (query: string) => void
  readonly onRemove: (query: string) => void
}

class SearchHistoryChip extends React.Component<ISearchHistoryChipProps> {
  private onSelectClick = () => {
    this.props.onSelect(this.props.query)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onSelect(this.props.query)
    }
  }

  private onRemoveClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    this.props.onRemove(this.props.query)
  }

  public render() {
    const { query } = this.props
    return (
      <div
        className="repository-search-history-chip"
        onClick={this.onSelectClick}
        role="button"
        tabIndex={0}
        onKeyDown={this.onKeyDown}
      >
        <span className="repository-search-history-chip-text">{query}</span>
        <button
          type="button"
          className="repository-search-history-chip-remove"
          onClick={this.onRemoveClick}
          aria-label={`Remove ${query} from search history`}
        >
          <Octicon symbol={octicons.x} />
        </button>
      </div>
    )
  }
}

interface ISearchHistoryDropdownItemProps {
  readonly query: string
  readonly index: number
  readonly isSelected: boolean
  readonly onSelect: (query: string) => void
  readonly onHover: (index: number) => void
  readonly onRemove: (query: string) => void
}

class SearchHistoryDropdownItem extends React.Component<ISearchHistoryDropdownItemProps> {
  private onClick = () => {
    this.props.onSelect(this.props.query)
  }

  private onMouseEnter = () => {
    this.props.onHover(this.props.index)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onSelect(this.props.query)
    }
  }

  private onRemoveClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    this.props.onRemove(this.props.query)
  }

  public render() {
    const { query, isSelected } = this.props
    return (
      <div
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        className={classNames('repository-search-history-dropdown-item', {
          selected: isSelected,
        })}
        onClick={this.onClick}
        onKeyDown={this.onKeyDown}
        onMouseEnter={this.onMouseEnter}
      >
        <Octicon
          symbol={octicons.history}
          className="repository-search-history-dropdown-icon"
        />
        <span className="repository-search-history-dropdown-text">{query}</span>
        <button
          type="button"
          className="repository-search-history-chip-remove"
          onClick={this.onRemoveClick}
          aria-label={`Remove ${query} from search history`}
        >
          <Octicon symbol={octicons.x} />
        </button>
      </div>
    )
  }
}

/** The list of user-added repositories. */
export class RepositoriesList extends React.Component<
  IRepositoriesListProps,
  IRepositoriesListState
> {
  /**
   * A memoized function for grouping repositories for display
   * in the FilterList. The groups will not be recomputed while the repositories,
   * local state, recent repositories, and accounts have the same references.
   */
  private getRepositoryGroups = memoizeOne(
    (
      repositories: ReadonlyArray<Repositoryish> | null,
      localRepositoryStateLookup: ReadonlyMap<number, ILocalRepositoryState>,
      recentRepositories: ReadonlyArray<number>,
      accounts: ReadonlyArray<Account>
    ) =>
      repositories === null
        ? []
        : groupRepositories(
            repositories,
            localRepositoryStateLookup,
            recentRepositories,
            accounts
          )
  )

  /**
   * A memoized function for finding the selected list item based
   * on an IAPIRepository instance. The selected item will not be
   * recomputed as long as the provided list of repositories and
   * the selected data object is equal to the last time the method
   * was called (reference equality).
   *
   * See findMatchingListItem for more details.
   */
  private sectionFilterListRef: SectionFilterList<
    IRepositoryListItem,
    RepositoryListGroup
  > | null = null

  private getSelectedListItem = memoizeOne(findMatchingListItem)

  public constructor(props: IRepositoriesListProps) {
    super(props)

    this.state = {
      newRepositoryMenuExpanded: false,
      selectedItem: null,
      historyDropdownOpen: false,
      historySelectedIndex: 0,
    }
  }

  private renderItem = (item: IRepositoryListItem, matches: IMatches) => {
    const repository = item.repository
    return (
      <RepositoryListItem
        key={repository.id}
        repository={repository}
        needsDisambiguation={item.needsDisambiguation}
        matches={matches}
        aheadBehind={item.aheadBehind}
        changedFilesCount={item.changedFilesCount}
      />
    )
  }

  private getAheadBehindTooltip = (aheadBehind: IAheadBehind | null) => {
    if (aheadBehind === null) {
      return null
    }

    const { ahead, behind } = aheadBehind

    if (behind === 0 && ahead === 0) {
      return null
    }

    return (
      'The currently checked out branch is' +
      (behind ? ` ${commitGrammar(behind)} behind ` : '') +
      (behind && ahead ? 'and' : '') +
      (ahead ? ` ${commitGrammar(ahead)} ahead of ` : '') +
      'its tracked branch.'
    )
  }

  private renderRowFocusTooltip = (
    item: IRepositoryListItem
  ): JSX.Element | string | null => {
    const { repository, aheadBehind, changedFilesCount } = item
    const gitHubRepo =
      repository instanceof Repository ? repository.gitHubRepository : null
    const alias = repository instanceof Repository ? repository.alias : null
    const realName = gitHubRepo ? gitHubRepo.fullName : repository.name
    const aheadBehindTooltip = this.getAheadBehindTooltip(aheadBehind)
    const hasChanges = changedFilesCount > 0
    const uncommittedChangesTooltip = hasChanges
      ? `There are uncommitted changes in this repository.`
      : null

    const ahead = aheadBehind?.ahead ?? 0
    const behind = aheadBehind?.behind ?? 0

    return (
      <div className="repository-list-item-tooltip list-item-tooltip">
        <div>
          <div className="label">Full Name: </div>
          {realName}
          {alias && <> ({alias})</>}
        </div>
        <div>
          <div className="label">Path: </div>
          {repository.path}
        </div>
        {aheadBehindTooltip && (
          <div>
            <div className="label">
              <div className="ahead-behind">
                {ahead > 0 && <Octicon symbol={octicons.arrowUp} />}
                {behind > 0 && <Octicon symbol={octicons.arrowDown} />}
              </div>
            </div>
            {aheadBehindTooltip}
          </div>
        )}
        {uncommittedChangesTooltip && (
          <div>
            <div className="label">
              <span className="change-indicator-wrapper">
                <Octicon symbol={octicons.dotFill} />
              </span>
            </div>
            {uncommittedChangesTooltip}
          </div>
        )}
      </div>
    )
  }

  private getGroupLabel(group: RepositoryListGroup) {
    const { kind } = group
    const qualifier =
      kind === 'recent' || group.accountLogin === undefined
        ? ''
        : ` \u2014 ${
            group.accountLogin === null
              ? 'Unassociated'
              : `@${group.accountLogin}`
          }`
    if (kind === 'enterprise') {
      return group.host + qualifier
    } else if (kind === 'other') {
      return 'Other' + qualifier
    } else if (kind === 'dotcom') {
      return group.owner.login + qualifier
    } else if (kind === 'recent') {
      return 'Recent'
    } else {
      assertNever(kind, `Unknown repository group kind ${kind}`)
    }
  }

  private renderGroupHeader = (group: RepositoryListGroup) => {
    const label = this.getGroupLabel(group)

    return (
      <TooltippedContent
        key={getGroupKey(group)}
        className="filter-list-group-header"
        tooltip={label}
        onlyWhenOverflowed={true}
        tagName="div"
      >
        {label}
      </TooltippedContent>
    )
  }

  private onItemClick = (item: IRepositoryListItem) => {
    const trimmedFilter = this.props.filterText.trim()
    if (trimmedFilter.length > 0) {
      this.props.dispatcher.addRepositorySearchHistory(trimmedFilter)
    }

    const hasIndicator =
      item.changedFilesCount > 0 ||
      (item.aheadBehind !== null
        ? item.aheadBehind.ahead > 0 || item.aheadBehind.behind > 0
        : false)
    this.props.dispatcher.recordRepoClicked(hasIndicator)
    this.props.onSelectionChanged(item.repository)
  }

  private onItemContextMenu = (
    item: IRepositoryListItem,
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    event.preventDefault()

    const items = generateRepositoryListContextMenu({
      onRemoveRepository: this.props.onRemoveRepository,
      onShowRepository: this.props.onShowRepository,
      onOpenInShell: this.props.onOpenInShell,
      onOpenInExternalEditor: this.props.onOpenInExternalEditor,
      askForConfirmationOnRemoveRepository:
        this.props.askForConfirmationOnRemoveRepository,
      accounts: this.props.accounts,
      onChangeRepositoryAccount: this.props.onChangeRepositoryAccount,
      onShowRepositorySettings: this.props.onShowRepositorySettings,
      externalEditorLabel: this.props.externalEditorLabel,
      onChangeRepositoryAlias: this.onChangeRepositoryAlias,
      onRemoveRepositoryAlias: this.onRemoveRepositoryAlias,
      onViewOnGitHub: this.props.onViewOnGitHub,
      onCreateWorktree: this.onCreateWorktree,
      onShowWorktrees: this.onShowWorktrees,
      repository: item.repository,
      shellLabel: this.props.shellLabel,
    })

    showContextualMenu(items)
  }

  private getItemAriaLabel = (item: IRepositoryListItem) => item.repository.name
  private getGroupAriaLabelGetter =
    (
      groups: ReadonlyArray<
        IFilterListGroup<IRepositoryListItem, RepositoryListGroup>
      >
    ) =>
    (group: number) =>
      this.getGroupLabel(groups[group].identifier)

  public render() {
    const groups = this.getRepositoryGroups(
      this.props.repositories,
      this.props.localRepositoryStateLookup,
      this.props.recentRepositories,
      this.props.accounts
    )

    // So there's two types of selection at play here. There's the repository
    // selection for the whole app and then there's the keyboard selection in
    // the list itself. If the user has selected a repository using keyboard
    // navigation we want to honor that selection. If the user hasn't selected a
    // repository yet we'll select the repository currently selected in the app.
    const selectedItem =
      this.state.selectedItem ??
      this.getSelectedListItem(groups, this.props.selectedRepository)

    return (
      <div className="repository-list">
        <SectionFilterList<IRepositoryListItem, RepositoryListGroup>
          ref={this.onSectionFilterListRef}
          rowHeight={RowHeight}
          selectedItem={selectedItem}
          filterText={this.props.filterText}
          onFilterTextChanged={this.props.onFilterTextChanged}
          onFilterKeyDown={this.onFilterKeyDown}
          renderItem={this.renderItem}
          renderRowFocusTooltip={this.renderRowFocusTooltip}
          renderGroupHeader={this.renderGroupHeader}
          onItemClick={this.onItemClick}
          renderPostFilter={this.renderPostFilter}
          renderPostFilterRow={this.renderSearchHistory}
          renderNoItems={this.renderNoItems}
          groups={groups}
          invalidationProps={{
            repositories: this.props.repositories,
            filterText: this.props.filterText,
            repositorySearchHistory: this.props.repositorySearchHistory,
            accounts: this.props.accounts,
          }}
          onItemContextMenu={this.onItemContextMenu}
          getGroupAriaLabel={this.getGroupAriaLabelGetter(groups)}
          getItemAriaLabel={this.getItemAriaLabel}
          onSelectionChanged={this.onSelectionChanged}
        />
      </div>
    )
  }

  private onSectionFilterListRef = (
    instance: SectionFilterList<IRepositoryListItem, RepositoryListGroup> | null
  ) => {
    this.sectionFilterListRef = instance
  }

  private getMatchingSearchHistory(): ReadonlyArray<string> {
    const history = this.props.repositorySearchHistory ?? []
    const needle = this.props.filterText.trim().toLowerCase()
    if (needle.length === 0) {
      return history
    }
    return history.filter(item => item.toLowerCase().includes(needle))
  }

  private onToggleHistoryDropdown = () => {
    this.setState(
      prevState => ({
        historyDropdownOpen: !prevState.historyDropdownOpen,
        historySelectedIndex: 0,
      }),
      () => {
        this.sectionFilterListRef?.focusFilterTextBox()
      }
    )
  }

  private onFilterKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const matchingHistory = this.getMatchingSearchHistory()

    if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      if ((this.props.repositorySearchHistory?.length ?? 0) === 0) {
        return
      }
      event.preventDefault()
      if (!this.state.historyDropdownOpen) {
        this.setState({
          historyDropdownOpen: true,
          historySelectedIndex: 0,
        })
        return
      }
      if (matchingHistory.length > 0) {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        this.setState(prevState => ({
          historySelectedIndex:
            (prevState.historySelectedIndex + delta + matchingHistory.length) %
            matchingHistory.length,
        }))
      }
      return
    }

    if (this.state.historyDropdownOpen) {
      if (event.key === 'Escape') {
        event.preventDefault()
        this.setState({ historyDropdownOpen: false })
        return
      }
      if (event.key === 'ArrowDown' && matchingHistory.length > 0) {
        event.preventDefault()
        this.setState(prevState => ({
          historySelectedIndex:
            (prevState.historySelectedIndex + 1) % matchingHistory.length,
        }))
        return
      }
      if (event.key === 'ArrowUp' && matchingHistory.length > 0) {
        event.preventDefault()
        this.setState(prevState => ({
          historySelectedIndex:
            (prevState.historySelectedIndex - 1 + matchingHistory.length) %
            matchingHistory.length,
        }))
        return
      }
      if (event.key === 'Enter' && matchingHistory.length > 0) {
        event.preventDefault()
        const selected =
          matchingHistory[
            Math.min(this.state.historySelectedIndex, matchingHistory.length - 1)
          ]
        if (selected !== undefined) {
          this.onSearchHistoryItemClick(selected)
        }
        return
      }
    }

    if (event.key === 'Enter') {
      const trimmedFilter = this.props.filterText.trim()
      if (trimmedFilter.length > 0) {
        this.props.dispatcher.addRepositorySearchHistory(trimmedFilter)
      }
    }
  }

  private onSearchHistoryItemClick = (query: string) => {
    this.setState({ historyDropdownOpen: false, historySelectedIndex: 0 })
    this.props.onFilterTextChanged(query)
    this.props.dispatcher.addRepositorySearchHistory(query)
    this.sectionFilterListRef?.focusFilterTextBox()
  }

  private onRemoveSearchHistoryItem = (query: string) => {
    this.props.dispatcher.removeRepositorySearchHistoryItem(query)
  }

  private onClearSearchHistory = () => {
    this.setState({ historyDropdownOpen: false, historySelectedIndex: 0 })
    this.props.dispatcher.clearRepositorySearchHistory()
  }

  private onHistoryItemHover = (index: number) => {
    this.setState({ historySelectedIndex: index })
  }

  private renderSearchHistory = () => {
    const history = this.props.repositorySearchHistory
    if (!history || history.length === 0) {
      return null
    }

    if (this.state.historyDropdownOpen) {
      const matching = this.getMatchingSearchHistory()
      const clampedIndex =
        matching.length > 0
          ? Math.min(this.state.historySelectedIndex, matching.length - 1)
          : -1

      return (
        <div
          className="repository-search-history-dropdown"
          role="listbox"
          aria-label="Repository search history"
        >
          <div className="repository-search-history-header">
            <span className="repository-search-history-title">
              <Octicon symbol={octicons.history} />
              Quick choose search history
            </span>
            <button
              type="button"
              className="repository-search-history-clear"
              onClick={this.onClearSearchHistory}
              aria-label="Clear recent searches"
            >
              Clear
            </button>
          </div>
          {matching.length === 0 ? (
            <div className="repository-search-history-empty">
              No matching search history
            </div>
          ) : (
            <div className="repository-search-history-dropdown-items">
              {matching.map((query, index) => (
                <SearchHistoryDropdownItem
                  key={query}
                  query={query}
                  index={index}
                  isSelected={index === clampedIndex}
                  onSelect={this.onSearchHistoryItemClick}
                  onHover={this.onHistoryItemHover}
                  onRemove={this.onRemoveSearchHistoryItem}
                />
              ))}
            </div>
          )}
        </div>
      )
    }

    if (this.props.filterText.trim().length > 0) {
      return null
    }

    return (
      <div className="repository-search-history">
        <div className="repository-search-history-header">
          <span className="repository-search-history-title">
            <Octicon symbol={octicons.history} />
            Recent searches
          </span>
          <button
            type="button"
            className="repository-search-history-clear"
            onClick={this.onClearSearchHistory}
            aria-label="Clear recent searches"
          >
            Clear
          </button>
        </div>
        <div className="repository-search-history-items">
          {history.map(query => (
            <SearchHistoryChip
              key={query}
              query={query}
              onSelect={this.onSearchHistoryItemClick}
              onRemove={this.onRemoveSearchHistoryItem}
            />
          ))}
        </div>
      </div>
    )
  }

  private onSelectionChanged = (selectedItem: IRepositoryListItem | null) => {
    this.setState({ selectedItem })
  }

  private renderPostFilter = () => {
    const isDocked = this.props.isDocked ?? false
    const dockTooltip = isDocked
      ? 'Undock repository list'
      : 'Dock repository list to sidebar'
    const hasHistory = (this.props.repositorySearchHistory?.length ?? 0) > 0

    return (
      <div className="repository-list-post-filter-actions">
        {hasHistory && (
          <Button
            className={classNames('search-history-toggle-button', {
              active: this.state.historyDropdownOpen,
            })}
            onClick={this.onToggleHistoryDropdown}
            ariaExpanded={this.state.historyDropdownOpen}
            tooltip="Search history (Alt+Down)"
            ariaLabel="Search history"
          >
            <Octicon symbol={octicons.history} />
          </Button>
        )}
        <Button
          className="new-repository-button"
          onClick={this.onNewRepositoryButtonClick}
          ariaExpanded={this.state.newRepositoryMenuExpanded}
          onKeyDown={this.onNewRepositoryButtonKeyDown}
        >
          Add
          <Octicon symbol={octicons.triangleDown} />
        </Button>
        {this.props.onToggleDock && (
          <Button
            className={classNames('dock-toggle-button', { docked: isDocked })}
            onClick={this.props.onToggleDock}
            tooltip={dockTooltip}
            ariaLabel={dockTooltip}
          >
            <Octicon symbol={isDocked ? octicons.pinSlash : octicons.pin} />
          </Button>
        )}
      </div>
    )
  }

  private onNewRepositoryButtonKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (event.key === 'ArrowDown') {
      this.onNewRepositoryButtonClick()
    }
  }

  private renderNoItems = () => {
    return (
      <div className="no-items no-results-found">
        <img src={BlankSlateImage} className="blankslate-image" alt="" />
        <div className="title">Sorry, I can't find that repository</div>

        <div className="protip">
          ProTip! Press{' '}
          <div className="kbd-shortcut">
            <KeyboardShortcut darwinKeys={['⌘', 'O']} keys={['Ctrl', 'O']} />
          </div>{' '}
          to quickly add a local repository, and{' '}
          <div className="kbd-shortcut">
            <KeyboardShortcut
              darwinKeys={['⇧', '⌘', 'O']}
              keys={['Ctrl', 'Shift', 'O']}
            />
          </div>{' '}
          to clone from anywhere within the app
        </div>
      </div>
    )
  }

  private onNewRepositoryButtonClick = () => {
    const items: IMenuItem[] = [
      {
        label: __DARWIN__ ? 'Clone Repository…' : 'Clone repository…',
        icon: getMenuIcon('repoClone'),
        action: this.onCloneRepository,
      },
      {
        label: __DARWIN__ ? 'Create New Repository…' : 'Create new repository…',
        icon: getMenuIcon('repo'),
        action: this.onCreateNewRepository,
      },
      {
        label: __DARWIN__
          ? 'Add Existing Repository…'
          : 'Add existing repository…',
        icon: getMenuIcon('plus'),
        action: this.onAddExistingRepository,
      },
    ]

    this.setState({ newRepositoryMenuExpanded: true })
    showContextualMenu(items).then(() => {
      this.setState({ newRepositoryMenuExpanded: false })
    })
  }

  private onCloneRepository = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.CloneRepository,
      initialURL: null,
    })
  }

  private onAddExistingRepository = () => {
    this.props.dispatcher.showPopup({ type: PopupType.AddRepository })
  }

  private onCreateNewRepository = () => {
    this.props.dispatcher.showPopup({ type: PopupType.CreateRepository })
  }

  private onChangeRepositoryAlias = (repository: Repository) => {
    this.props.dispatcher.showPopup({
      type: PopupType.ChangeRepositoryAlias,
      repository,
    })
  }

  private onRemoveRepositoryAlias = (repository: Repository) => {
    this.props.dispatcher.changeRepositoryAlias(repository, null)
  }

  private onCreateWorktree = (repository: Repository) => {
    this.props.dispatcher.showPopup({
      type: PopupType.AddWorktree,
      repository,
    })
  }

  private onShowWorktrees = (repository: Repository) => {
    this.props.dispatcher.selectRepository(repository)
    this.props.dispatcher.showWorktreesFoldout()
  }
}
