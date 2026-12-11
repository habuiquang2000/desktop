import * as React from 'react'
import * as Path from 'path'
import { readFile, stat } from 'fs/promises'
import classNames from 'classnames'
import { Repository } from '../../models/repository'
import { ISelectedSearchMatch } from './repository-search-sidebar'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Button } from '../lib/button'

interface IRepositorySearchPreviewProps {
  readonly repository: Repository
  readonly selectedMatch: ISelectedSearchMatch | null
  readonly onOpenInExternalEditor: (fullPath: string) => void
  readonly onRevealInFileManager: (fullPath: string) => void
}

interface IRepositorySearchPreviewState {
  readonly lines: ReadonlyArray<string> | null
  readonly error: string | null
  readonly isLoading: boolean
}

const MaxPreviewBytes = 1024 * 1024 // 1 MB

export class RepositorySearchPreview extends React.Component<
  IRepositorySearchPreviewProps,
  IRepositorySearchPreviewState
> {
  private isMountedFlag = false
  private loadSequence = 0
  private activeLineRef = React.createRef<HTMLDivElement>()

  public constructor(props: IRepositorySearchPreviewProps) {
    super(props)
    this.state = {
      lines: null,
      error: null,
      isLoading: false,
    }
  }

  public componentDidMount() {
    this.isMountedFlag = true
    this.loadSelectedFile()
  }

  public componentDidUpdate(prevProps: IRepositorySearchPreviewProps) {
    const prevPath = prevProps.selectedMatch?.filePath
    const nextPath = this.props.selectedMatch?.filePath
    const prevLine = prevProps.selectedMatch?.lineNumber
    const nextLine = this.props.selectedMatch?.lineNumber

    if (prevProps.repository.id !== this.props.repository.id || prevPath !== nextPath) {
      this.loadSelectedFile()
    } else if (prevLine !== nextLine) {
      this.scrollToActiveLine()
    }
  }

  public componentWillUnmount() {
    this.isMountedFlag = false
  }

  private scrollToActiveLine = () => {
    this.activeLineRef.current?.scrollIntoView({ block: 'center' })
  }

  private async loadSelectedFile() {
    const { selectedMatch, repository } = this.props
    if (!selectedMatch) {
      this.setState({
        lines: null,
        error: null,
        isLoading: false,
      })
      return
    }

    const fullPath = Path.join(repository.path, selectedMatch.filePath)
    const seq = ++this.loadSequence
    this.setState({ isLoading: true, error: null })

    try {
      const info = await stat(fullPath)
      if (!this.isMountedFlag || seq !== this.loadSequence) {
        return
      }
      if (info.size > MaxPreviewBytes) {
        this.setState({
          lines: null,
          error: 'File is too large to preview (> 1 MB).',
          isLoading: false,
        })
        return
      }

      const content = await readFile(fullPath, 'utf8')
      if (!this.isMountedFlag || seq !== this.loadSequence) {
        return
      }

      this.setState(
        {
          lines: content.split(/\r?\n/),
          error: null,
          isLoading: false,
        },
        this.scrollToActiveLine
      )
    } catch (error) {
      if (!this.isMountedFlag || seq !== this.loadSequence) {
        return
      }
      this.setState({
        lines: null,
        error: error instanceof Error ? error.message : String(error),
        isLoading: false,
      })
    }
  }

  private renderLineText(line: string, lineNumber: number): React.ReactNode {
    const { selectedMatch } = this.props
    if (!selectedMatch || selectedMatch.lineNumber !== lineNumber) {
      return line
    }

    const start = Math.max(0, selectedMatch.column - 1)
    const end = Math.min(
      line.length,
      start + Math.max(1, selectedMatch.matchLength)
    )

    return (
      <>
        {line.slice(0, start)}
        <mark className="search-preview-match">{line.slice(start, end)}</mark>
        {line.slice(end)}
      </>
    )
  }

  private onRevealClick = () => {
    const { selectedMatch, repository } = this.props
    if (!selectedMatch) {
      return
    }
    this.props.onRevealInFileManager(
      Path.join(repository.path, selectedMatch.filePath)
    )
  }

  private onOpenInEditorClick = () => {
    const { selectedMatch, repository } = this.props
    if (!selectedMatch) {
      return
    }
    this.props.onOpenInExternalEditor(
      Path.join(repository.path, selectedMatch.filePath)
    )
  }

  public render() {
    const { selectedMatch } = this.props
    const { lines, error, isLoading } = this.state

    if (!selectedMatch) {
      return (
        <div className="repository-search-preview empty">
          <Octicon symbol={octicons.search} className="empty-icon" />
          <div className="empty-title">Search in Files</div>
          <div className="empty-subtitle">
            Search across tracked repository files with Match Case, Whole Word,
            Regex, and include/exclude filters.
          </div>
        </div>
      )
    }

    return (
      <div className="repository-search-preview">
        <div className="search-preview-header">
          <div className="search-preview-path">
            <Octicon symbol={octicons.file} />
            <span className="path-text">{selectedMatch.filePath}</span>
            <span className="line-badge">Line {selectedMatch.lineNumber}</span>
          </div>
          <div className="search-preview-actions">
            <Button
              onClick={this.onRevealClick}
              tooltip="Reveal in File Manager"
            >
              Reveal
            </Button>
            <Button
              onClick={this.onOpenInEditorClick}
              tooltip="Open in External Editor"
            >
              Open in Editor
            </Button>
          </div>
        </div>

        <div className="search-preview-body">
          {isLoading ? (
            <div className="search-preview-message">Loading file…</div>
          ) : error ? (
            <div className="search-preview-message error">{error}</div>
          ) : lines ? (
            <div className="search-preview-code">
              {lines.map((line, index) => {
                const lineNumber = index + 1
                const isActive = lineNumber === selectedMatch.lineNumber
                return (
                  <div
                    key={lineNumber}
                    ref={isActive ? this.activeLineRef : undefined}
                    className={classNames('search-preview-line', {
                      active: isActive,
                    })}
                  >
                    <span className="search-preview-line-num">
                      {lineNumber}
                    </span>
                    <span className="search-preview-line-text">
                      {this.renderLineText(line, lineNumber)}
                    </span>
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>
    )
  }
}
