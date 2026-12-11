import * as React from 'react'
import * as Path from 'path'
import classNames from 'classnames'
import { Repository } from '../../models/repository'
import {
  ISearchFileResult,
  ISearchFilesResult,
  ISearchMatch,
  searchRepositoryFiles,
} from '../../lib/git/grep'
import { getStringArray, setStringArray } from '../../lib/local-storage'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'

const FileSearchHistoryKey = 'file-search-history'
const MaxFileSearchHistory = 15

export interface ISelectedSearchMatch {
  readonly filePath: string
  readonly lineNumber: number
  readonly column: number
  readonly matchLength: number
  readonly query: string
  readonly caseSensitive: boolean
  readonly useRegex: boolean
}

interface IRepositorySearchSidebarProps {
  readonly repository: Repository
  readonly initialQuery?: string
  readonly selectedMatch: ISelectedSearchMatch | null
  readonly onSelectMatch: (match: ISelectedSearchMatch) => void
}

interface IRepositorySearchSidebarState {
  readonly query: string
  readonly caseSensitive: boolean
  readonly wholeWord: boolean
  readonly useRegex: boolean
  readonly includeGlob: string
  readonly excludeGlob: string
  readonly showDetails: boolean
  readonly isSearching: boolean
  readonly results: ISearchFilesResult | null
  readonly collapsedFiles: ReadonlySet<string>
  readonly history: ReadonlyArray<string>
  readonly historyDropdownOpen: boolean
  readonly historySelectedIndex: number
}

function renderMatchSnippet(match: ISearchMatch): React.ReactNode {
  const text = match.lineText
  const start = Math.max(0, match.column - 1)
  const end = Math.min(text.length, start + Math.max(1, match.matchLength))

  // Trim leading whitespace for compact display while preserving highlight offset
  const leadingSpaces = text.length - text.trimStart().length
  const visibleStart = Math.min(leadingSpaces, start)

  const before = text.slice(visibleStart, start)
  const matched = text.slice(start, end)
  const after = text.slice(end)

  return (
    <span className="search-match-snippet">
      {before}
      <mark className="search-match-highlight">{matched}</mark>
      {after}
    </span>
  )
}

interface ISearchMatchRowProps {
  readonly filePath: string
  readonly match: ISearchMatch
  readonly isSelected: boolean
  readonly onSelect: (filePath: string, match: ISearchMatch) => void
}

class SearchMatchRow extends React.Component<ISearchMatchRowProps> {
  private onClick = () => {
    this.props.onSelect(this.props.filePath, this.props.match)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onSelect(this.props.filePath, this.props.match)
    }
  }

  public render() {
    const { match, isSelected } = this.props
    return (
      <div
        className={classNames('search-match-row', {
          selected: isSelected,
        })}
        role="button"
        tabIndex={0}
        onClick={this.onClick}
        onKeyDown={this.onKeyDown}
      >
        <span className="search-match-line-num">{match.lineNumber}</span>
        {renderMatchSnippet(match)}
      </div>
    )
  }
}

interface ISearchFileGroupItemProps {
  readonly fileResult: ISearchFileResult
  readonly isCollapsed: boolean
  readonly selectedMatch: ISelectedSearchMatch | null
  readonly onToggleCollapsed: (filePath: string) => void
  readonly onSelectMatch: (filePath: string, match: ISearchMatch) => void
}

class SearchFileGroupItem extends React.Component<ISearchFileGroupItemProps> {
  private onHeaderClick = () => {
    this.props.onToggleCollapsed(this.props.fileResult.filePath)
  }

  private onHeaderKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onToggleCollapsed(this.props.fileResult.filePath)
    }
  }

  public render() {
    const { fileResult, isCollapsed, selectedMatch, onSelectMatch } = this.props
    const fileName = Path.basename(fileResult.filePath)
    const dirName = Path.dirname(fileResult.filePath)

    return (
      <div className="search-file-group">
        <div
          className="search-file-header"
          role="button"
          tabIndex={0}
          aria-expanded={!isCollapsed}
          onClick={this.onHeaderClick}
          onKeyDown={this.onHeaderKeyDown}
        >
          <Octicon
            symbol={isCollapsed ? octicons.chevronRight : octicons.chevronDown}
            className="search-file-chevron"
          />
          <Octicon symbol={octicons.file} className="search-file-icon" />
          <span className="search-file-name">{fileName}</span>
          {dirName !== '.' && <span className="search-file-dir">{dirName}</span>}
          <span className="search-file-count">{fileResult.matches.length}</span>
        </div>

        {!isCollapsed && (
          <div className="search-file-matches">
            {fileResult.matches.map((match, idx) => {
              const isSelected =
                selectedMatch !== null &&
                selectedMatch.filePath === fileResult.filePath &&
                selectedMatch.lineNumber === match.lineNumber &&
                selectedMatch.column === match.column

              return (
                <SearchMatchRow
                  key={`${fileResult.filePath}:${match.lineNumber}:${match.column}:${idx}`}
                  filePath={fileResult.filePath}
                  match={match}
                  isSelected={isSelected}
                  onSelect={onSelectMatch}
                />
              )
            })}
          </div>
        )}
      </div>
    )
  }
}

interface ISearchHistoryRowProps {
  readonly item: string
  readonly isSelected: boolean
  readonly onApply: (query: string) => void
  readonly onRemove: (query: string) => void
}

class SearchHistoryRow extends React.Component<ISearchHistoryRowProps> {
  private onClick = () => {
    this.props.onApply(this.props.item)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onApply(this.props.item)
    }
  }

  private onRemoveClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    this.props.onRemove(this.props.item)
  }

  public render() {
    const { item, isSelected } = this.props
    return (
      <div
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        className={classNames('search-history-dropdown-item', {
          selected: isSelected,
        })}
        onClick={this.onClick}
        onKeyDown={this.onKeyDown}
      >
        <Octicon symbol={octicons.history} />
        <span className="search-history-item-text">{item}</span>
        <button
          type="button"
          className="search-history-item-remove"
          onClick={this.onRemoveClick}
          aria-label={`Remove ${item} from file search history`}
        >
          <Octicon symbol={octicons.x} />
        </button>
      </div>
    )
  }
}

export class RepositorySearchSidebar extends React.Component<
  IRepositorySearchSidebarProps,
  IRepositorySearchSidebarState
> {
  private searchInputRef = React.createRef<HTMLInputElement>()
  private debounceTimer: number | null = null
  private searchSequence = 0
  private isMountedFlag = false

  public constructor(props: IRepositorySearchSidebarProps) {
    super(props)

    this.state = {
      query: props.initialQuery ?? '',
      caseSensitive: false,
      wholeWord: false,
      useRegex: false,
      includeGlob: '',
      excludeGlob: '',
      showDetails: false,
      isSearching: false,
      results: null,
      collapsedFiles: new Set(),
      history: getStringArray(FileSearchHistoryKey),
      historyDropdownOpen: false,
      historySelectedIndex: 0,
    }
  }

  public componentDidMount() {
    this.isMountedFlag = true
    this.searchInputRef.current?.focus()
    if (this.state.query.trim().length > 0) {
      this.executeSearch()
    }
  }

  public componentDidUpdate(prevProps: IRepositorySearchSidebarProps) {
    if (prevProps.repository.id !== this.props.repository.id) {
      this.setState(
        {
          results: null,
          collapsedFiles: new Set(),
          isSearching: false,
        },
        () => {
          if (this.state.query.trim().length > 0) {
            this.executeSearch()
          }
        }
      )
    } else if (
      this.props.initialQuery !== undefined &&
      this.props.initialQuery !== prevProps.initialQuery &&
      this.props.initialQuery !== this.state.query
    ) {
      this.setState({ query: this.props.initialQuery }, () => {
        this.executeSearch()
        this.searchInputRef.current?.focus()
      })
    }
  }

  public componentWillUnmount() {
    this.isMountedFlag = false
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer)
    }
  }

  public focus = () => {
    this.searchInputRef.current?.focus()
    this.searchInputRef.current?.select()
  }

  private addSearchHistory(query: string) {
    const trimmed = query.trim()
    if (trimmed.length === 0) {
      return
    }
    const updated = [
      trimmed,
      ...this.state.history.filter(item => item !== trimmed),
    ].slice(0, MaxFileSearchHistory)
    setStringArray(FileSearchHistoryKey, updated)
    this.setState({ history: updated })
  }

  private removeSearchHistoryItem(query: string) {
    const updated = this.state.history.filter(item => item !== query)
    setStringArray(FileSearchHistoryKey, updated)
    this.setState({ history: updated })
  }

  private clearSearchHistory = () => {
    localStorage.removeItem(FileSearchHistoryKey)
    this.setState({
      history: [],
      historyDropdownOpen: false,
      historySelectedIndex: 0,
    })
  }

  private scheduleSearch = () => {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = window.setTimeout(() => {
      this.executeSearch()
    }, 200)
  }

  private async executeSearch() {
    const { query, caseSensitive, wholeWord, useRegex, includeGlob, excludeGlob } =
      this.state
    const trimmed = query.trim()

    if (trimmed.length === 0) {
      this.searchSequence++
      this.setState({ results: null, isSearching: false })
      return
    }

    const seq = ++this.searchSequence
    this.setState({ isSearching: true })

    try {
      const result = await searchRepositoryFiles(this.props.repository.path, {
        query,
        caseSensitive,
        wholeWord,
        useRegex,
        includeGlob,
        excludeGlob,
      })

      if (!this.isMountedFlag || seq !== this.searchSequence) {
        return
      }

      this.setState({
        results: result,
        isSearching: false,
        collapsedFiles: new Set(),
      })
    } catch (error) {
      if (!this.isMountedFlag || seq !== this.searchSequence) {
        return
      }
      this.setState({
        results: {
          files: [],
          totalMatches: 0,
          truncated: false,
          error: error instanceof Error ? error.message : String(error),
        },
        isSearching: false,
      })
    }
  }

  private onQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.setState(
      { query: event.target.value, historySelectedIndex: 0 },
      this.scheduleSearch
    )
  }

  private onQueryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const { history, historyDropdownOpen, historySelectedIndex } = this.state

    if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      if (history.length === 0) {
        return
      }
      event.preventDefault()
      if (!historyDropdownOpen) {
        this.setState({ historyDropdownOpen: true, historySelectedIndex: 0 })
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      this.setState({
        historySelectedIndex:
          (historySelectedIndex + delta + history.length) % history.length,
      })
      return
    }

    if (historyDropdownOpen && history.length > 0) {
      if (event.key === 'Escape') {
        event.preventDefault()
        this.setState({ historyDropdownOpen: false })
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        this.setState({
          historySelectedIndex: (historySelectedIndex + 1) % history.length,
        })
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        this.setState({
          historySelectedIndex:
            (historySelectedIndex - 1 + history.length) % history.length,
        })
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        const selected =
          history[Math.min(historySelectedIndex, history.length - 1)]
        if (selected !== undefined) {
          this.applyHistoryQuery(selected)
        }
        return
      }
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer)
      }
      this.addSearchHistory(this.state.query)
      this.executeSearch()
    }
  }

  private applyHistoryQuery = (query: string) => {
    this.addSearchHistory(query)
    this.setState(
      {
        query,
        historyDropdownOpen: false,
        historySelectedIndex: 0,
      },
      () => {
        this.executeSearch()
        this.searchInputRef.current?.focus()
      }
    )
  }

  private toggleOption = (
    key: 'caseSensitive' | 'wholeWord' | 'useRegex'
  ) => {
    this.setState(
      prev => ({
        ...prev,
        [key]: !prev[key],
      }),
      this.executeSearch
    )
  }

  private toggleFileCollapsed = (filePath: string) => {
    this.setState(prev => {
      const next = new Set(prev.collapsedFiles)
      if (next.has(filePath)) {
        next.delete(filePath)
      } else {
        next.add(filePath)
      }
      return { collapsedFiles: next }
    })
  }

  private collapseAll = () => {
    const files = this.state.results?.files ?? []
    this.setState({
      collapsedFiles: new Set(files.map(f => f.filePath)),
    })
  }

  private expandAll = () => {
    this.setState({ collapsedFiles: new Set() })
  }

  private clearSearch = () => {
    this.searchSequence++
    this.setState(
      {
        query: '',
        results: null,
        isSearching: false,
        collapsedFiles: new Set(),
      },
      () => {
        this.searchInputRef.current?.focus()
      }
    )
  }

  private onToggleCaseSensitive = () => {
    this.toggleOption('caseSensitive')
  }

  private onToggleWholeWord = () => {
    this.toggleOption('wholeWord')
  }

  private onToggleUseRegex = () => {
    this.toggleOption('useRegex')
  }

  private onToggleHistoryDropdown = () => {
    this.setState(prev => ({
      historyDropdownOpen: !prev.historyDropdownOpen,
      historySelectedIndex: 0,
    }))
  }

  private onToggleShowDetails = () => {
    this.setState(prev => ({ showDetails: !prev.showDetails }))
  }

  private onIncludeGlobChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    this.setState({ includeGlob: event.target.value }, this.scheduleSearch)
  }

  private onExcludeGlobChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    this.setState({ excludeGlob: event.target.value }, this.scheduleSearch)
  }

  private onRemoveHistoryItem = (query: string) => {
    this.removeSearchHistoryItem(query)
  }

  private onSelectMatchRow = (filePath: string, match: ISearchMatch) => {
    this.addSearchHistory(this.state.query)
    this.props.onSelectMatch({
      filePath,
      lineNumber: match.lineNumber,
      column: match.column,
      matchLength: match.matchLength,
      query: this.state.query,
      caseSensitive: this.state.caseSensitive,
      useRegex: this.state.useRegex,
    })
  }

  private renderFileGroup(fileResult: ISearchFileResult) {
    return (
      <SearchFileGroupItem
        key={fileResult.filePath}
        fileResult={fileResult}
        isCollapsed={this.state.collapsedFiles.has(fileResult.filePath)}
        selectedMatch={this.props.selectedMatch}
        onToggleCollapsed={this.toggleFileCollapsed}
        onSelectMatch={this.onSelectMatchRow}
      />
    )
  }

  public render() {
    const {
      query,
      caseSensitive,
      wholeWord,
      useRegex,
      includeGlob,
      excludeGlob,
      showDetails,
      isSearching,
      results,
      history,
      historyDropdownOpen,
      historySelectedIndex,
    } = this.state

    return (
      <div className="repository-search-sidebar">
        <div className="search-controls">
          <div className="search-input-container">
            <input
              ref={this.searchInputRef}
              type="text"
              className="search-input"
              placeholder="Search in files"
              value={query}
              onChange={this.onQueryChange}
              onKeyDown={this.onQueryKeyDown}
              aria-label="Search in files"
            />
            <div className="search-input-toggles">
              <button
                type="button"
                className={classNames('search-toggle-btn', {
                  active: caseSensitive,
                })}
                onClick={this.onToggleCaseSensitive}
                aria-label="Match Case"
                aria-pressed={caseSensitive}
              >
                Aa
              </button>
              <button
                type="button"
                className={classNames('search-toggle-btn', {
                  active: wholeWord,
                })}
                onClick={this.onToggleWholeWord}
                aria-label="Match Whole Word"
                aria-pressed={wholeWord}
              >
                ab
              </button>
              <button
                type="button"
                className={classNames('search-toggle-btn', {
                  active: useRegex,
                })}
                onClick={this.onToggleUseRegex}
                aria-label="Use Regular Expression"
                aria-pressed={useRegex}
              >
                .*
              </button>
            </div>
          </div>

          <div className="search-action-bar">
            {history.length > 0 && (
              <button
                type="button"
                className={classNames('search-icon-btn', {
                  active: historyDropdownOpen,
                })}
                onClick={this.onToggleHistoryDropdown}
                aria-label="Search History"
              >
                <Octicon symbol={octicons.history} />
              </button>
            )}
            <button
              type="button"
              className={classNames('search-icon-btn', { active: showDetails })}
              onClick={this.onToggleShowDetails}
              aria-label="Toggle Search Details"
            >
              <Octicon symbol={octicons.kebabHorizontal} />
            </button>
            {results && results.files.length > 0 && (
              <>
                <button
                  type="button"
                  className="search-icon-btn"
                  onClick={this.expandAll}
                  aria-label="Expand All"
                >
                  <Octicon symbol={octicons.unfold} />
                </button>
                <button
                  type="button"
                  className="search-icon-btn"
                  onClick={this.collapseAll}
                  aria-label="Collapse All"
                >
                  <Octicon symbol={octicons.fold} />
                </button>
              </>
            )}
            {query.length > 0 && (
              <button
                type="button"
                className="search-icon-btn"
                onClick={this.clearSearch}
                aria-label="Clear Search"
              >
                <Octicon symbol={octicons.x} />
              </button>
            )}
          </div>

          {historyDropdownOpen && history.length > 0 && (
            <div className="search-history-dropdown" role="listbox">
              <div className="search-history-dropdown-header">
                <span>Recent file searches</span>
                <button
                  type="button"
                  className="search-history-clear-btn"
                  onClick={this.clearSearchHistory}
                >
                  Clear
                </button>
              </div>
              {history.map((item, idx) => (
                <SearchHistoryRow
                  key={item}
                  item={item}
                  isSelected={idx === historySelectedIndex}
                  onApply={this.applyHistoryQuery}
                  onRemove={this.onRemoveHistoryItem}
                />
              ))}
            </div>
          )}

          {showDetails && (
            <div className="search-details">
              <label className="search-detail-field">
                <span>files to include</span>
                <input
                  type="text"
                  placeholder="e.g. *.ts, src/**"
                  value={includeGlob}
                  onChange={this.onIncludeGlobChange}
                />
              </label>
              <label className="search-detail-field">
                <span>files to exclude</span>
                <input
                  type="text"
                  placeholder="e.g. *.lock, dist/**"
                  value={excludeGlob}
                  onChange={this.onExcludeGlobChange}
                />
              </label>
            </div>
          )}
        </div>

        <div className="search-status-bar">
          {isSearching ? (
            <span>Searching…</span>
          ) : results?.error ? (
            <span className="search-error">{results.error}</span>
          ) : results ? (
            <span>
              {results.totalMatches === 0
                ? 'No results found'
                : `${results.totalMatches}${
                    results.truncated ? '+' : ''
                  } results in ${results.files.length} ${
                    results.files.length === 1 ? 'file' : 'files'
                  }`}
            </span>
          ) : (
            <span>Type to search tracked files</span>
          )}
        </div>

        <div className="search-results-list">
          {results?.files.map(file => this.renderFileGroup(file))}
        </div>
      </div>
    )
  }
}
