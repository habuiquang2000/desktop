import * as React from 'react'
import * as Path from 'path'
import { readFile, writeFile } from 'fs/promises'
import { Repository } from '../../models/repository'
import { Branch } from '../../models/branch'
import { PreMergeConflictSource } from '../../models/merge'
import { getPreMergeConflictContent } from '../../lib/git/merge-tree'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Loading } from '../lib/loading'
import {
  ConflictFileSegment,
  ConflictResolutionChoice,
  IConflictRegion,
  parseConflictFile,
  resolveConflictRegion,
} from './conflict-parser'

export type ConflictViewerMode =
  | {
      readonly kind: 'active-conflict'
    }
  | {
      readonly kind: 'pre-merge-preview'
      readonly oursBranch: Branch
      readonly theirsBranch: Branch
      readonly source: PreMergeConflictSource
    }

interface IConflictSourceViewerProps {
  readonly repository: Repository
  readonly filePath: string
  readonly mode: ConflictViewerMode
  readonly onResolved?: () => void
}

interface IConflictSourceViewerState {
  readonly isLoading: boolean
  readonly isSaving: boolean
  readonly error: string | null
  readonly content: string
  readonly activeConflictIndex: number
}

/**
 * GitHub Pull Request-style conflict source viewer and inline resolver.
 * Displays the full source file with highlighted `<<<<<<<` / `=======` /
 * `>>>>>>>` conflict blocks and optional per-hunk resolution actions.
 */
export class ConflictSourceViewer extends React.Component<
  IConflictSourceViewerProps,
  IConflictSourceViewerState
> {
  private conflictRefs = new Map<number, HTMLDivElement | null>()
  private loadGeneration = 0
  private isUnmounted = false

  public constructor(props: IConflictSourceViewerProps) {
    super(props)
    this.state = {
      isLoading: true,
      isSaving: false,
      error: null,
      content: '',
      activeConflictIndex: 0,
    }
  }

  public componentDidMount() {
    void this.loadContent()
  }

  public componentDidUpdate(prevProps: IConflictSourceViewerProps) {
    if (
      prevProps.repository.path !== this.props.repository.path ||
      prevProps.filePath !== this.props.filePath ||
      prevProps.mode.kind !== this.props.mode.kind ||
      (prevProps.mode.kind === 'pre-merge-preview' &&
        this.props.mode.kind === 'pre-merge-preview' &&
        (prevProps.mode.oursBranch.tip.sha !==
          this.props.mode.oursBranch.tip.sha ||
          prevProps.mode.theirsBranch.tip.sha !==
            this.props.mode.theirsBranch.tip.sha ||
          prevProps.mode.source !== this.props.mode.source))
    ) {
      void this.loadContent()
    }
  }

  public componentWillUnmount() {
    this.isUnmounted = true
  }

  private get canResolve(): boolean {
    if (this.props.mode.kind === 'active-conflict') {
      return true
    }
    return this.props.mode.source === 'working-directory'
  }

  private async loadContent(): Promise<void> {
    const generation = ++this.loadGeneration
    this.setState({
      isLoading: true,
      error: null,
      activeConflictIndex: 0,
    })

    try {
      let content: string | null = null

      if (this.props.mode.kind === 'active-conflict') {
        const fullPath = Path.join(
          this.props.repository.path,
          this.props.filePath
        )
        content = await readFile(fullPath, 'utf8')
      } else {
        content = await getPreMergeConflictContent(
          this.props.repository,
          this.props.mode.oursBranch,
          this.props.mode.theirsBranch,
          this.props.filePath,
          this.props.mode.source
        )
      }

      if (this.isUnmounted || generation !== this.loadGeneration) {
        return
      }

      if (content === null) {
        this.setState({
          isLoading: false,
          error: 'Unable to load conflict preview for this file.',
          content: '',
        })
        return
      }

      this.setState({
        isLoading: false,
        error: null,
        content,
      })
    } catch (err) {
      if (this.isUnmounted || generation !== this.loadGeneration) {
        return
      }

      const message =
        err instanceof Error ? err.message : 'Unable to load conflicted file.'
      this.setState({
        isLoading: false,
        error: message,
        content: '',
      })
    }
  }

  private async applyResolution(
    conflictId: number,
    choice: ConflictResolutionChoice
  ): Promise<void> {
    if (!this.canResolve || this.state.isSaving) {
      return
    }

    const updated = resolveConflictRegion(
      this.state.content,
      conflictId,
      choice
    )
    const fullPath = Path.join(this.props.repository.path, this.props.filePath)

    this.setState({ isSaving: true, error: null })

    try {
      await writeFile(fullPath, updated, 'utf8')
      if (this.isUnmounted) {
        return
      }

      this.setState(prevState => {
        const remaining = parseConflictFile(updated).filter(
          s => s.kind === 'conflict'
        ).length
        const nextIndex =
          remaining === 0
            ? 0
            : Math.min(prevState.activeConflictIndex, remaining - 1)
        return {
          isSaving: false,
          content: updated,
          activeConflictIndex: nextIndex,
        }
      })

      this.props.onResolved?.()
    } catch (err) {
      if (this.isUnmounted) {
        return
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to save conflict resolution.'
      this.setState({ isSaving: false, error: message })
    }
  }

  private scrollToConflict = (index: number) => {
    const el = this.conflictRefs.get(index)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    this.setState({ activeConflictIndex: index })
  }

  private onPrevConflict = () => {
    const conflicts = this.getConflictRegions()
    if (conflicts.length === 0) {
      return
    }
    const prevIndex =
      (this.state.activeConflictIndex - 1 + conflicts.length) % conflicts.length
    this.scrollToConflict(prevIndex)
  }

  private onNextConflict = () => {
    const conflicts = this.getConflictRegions()
    if (conflicts.length === 0) {
      return
    }
    const nextIndex = (this.state.activeConflictIndex + 1) % conflicts.length
    this.scrollToConflict(nextIndex)
  }

  private onResolutionButtonClick = (
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    const { conflictId, choice } = event.currentTarget.dataset
    if (conflictId === undefined || choice === undefined) {
      return
    }
    const parsedId = Number.parseInt(conflictId, 10)
    if (
      Number.isNaN(parsedId) ||
      (choice !== 'ours' && choice !== 'theirs' && choice !== 'both')
    ) {
      return
    }
    void this.applyResolution(parsedId, choice)
  }

  private getConflictRegions(): ReadonlyArray<IConflictRegion> {
    return parseConflictFile(this.state.content).filter(
      (s): s is IConflictRegion => s.kind === 'conflict'
    )
  }

  private setConflictRef = (index: number) => (el: HTMLDivElement | null) => {
    this.conflictRefs.set(index, el)
  }

  public render() {
    if (this.state.isLoading) {
      return (
        <div className="conflict-source-viewer conflict-source-viewer-loading">
          <Loading />
          <span>Loading conflict source…</span>
        </div>
      )
    }

    if (this.state.error !== null) {
      return (
        <div className="conflict-source-viewer conflict-source-viewer-error">
          <Octicon symbol={octicons.alert} />
          <span>{this.state.error}</span>
        </div>
      )
    }

    const segments = parseConflictFile(this.state.content)
    const conflicts = segments.filter(
      (s): s is IConflictRegion => s.kind === 'conflict'
    )

    return (
      <div className="conflict-source-viewer">
        {this.renderToolbar(conflicts.length)}
        <div className="conflict-source-scroll">
          {segments.map((segment, index) =>
            this.renderSegment(segment, index, conflicts.length)
          )}
        </div>
      </div>
    )
  }

  private renderToolbar(conflictCount: number) {
    const { mode } = this.props
    const isPreMerge = mode.kind === 'pre-merge-preview'

    return (
      <div className="conflict-source-toolbar">
        <div className="conflict-source-summary">
          {conflictCount > 0 ? (
            <span className="conflict-count-badge has-conflicts">
              <Octicon symbol={octicons.alert} />
              {conflictCount === 1
                ? '1 conflict'
                : `${conflictCount} conflicts`}
            </span>
          ) : (
            <span className="conflict-count-badge resolved">
              <Octicon symbol={octicons.check} />
              No conflicts remaining
            </span>
          )}

          {isPreMerge && (
            <span className="conflict-preview-label">
              Pre-merge preview vs <strong>{mode.theirsBranch.name}</strong>
              {mode.source === 'committed' ? ' (read-only)' : ''}
            </span>
          )}
        </div>

        {conflictCount > 0 && (
          <div className="conflict-nav-controls">
            <span className="conflict-nav-position">
              {this.state.activeConflictIndex + 1} / {conflictCount}
            </span>
            <button
              type="button"
              className="conflict-nav-button"
              onClick={this.onPrevConflict}
              aria-label="Previous conflict"
            >
              <Octicon symbol={octicons.chevronUp} />
            </button>
            <button
              type="button"
              className="conflict-nav-button"
              onClick={this.onNextConflict}
              aria-label="Next conflict"
            >
              <Octicon symbol={octicons.chevronDown} />
            </button>
          </div>
        )}
      </div>
    )
  }

  private renderSegment(
    segment: ConflictFileSegment,
    keyIndex: number,
    totalConflicts: number
  ) {
    if (segment.kind === 'context') {
      return (
        <div className="conflict-context-block" key={`ctx-${keyIndex}`}>
          {segment.lines.map((line, i) =>
            this.renderCodeLine(
              segment.startLine + i,
              line,
              'conflict-line context-line',
              `ctx-${keyIndex}-${i}`
            )
          )}
        </div>
      )
    }

    const {
      id,
      startLine,
      oursLabel,
      theirsLabel,
      oursLines,
      baseLines,
      theirsLines,
    } = segment

    const oursStartLine = startLine + 1
    const baseHeaderLine = oursStartLine + oursLines.length
    const dividerLine =
      baseLines.length > 0
        ? baseHeaderLine + 1 + baseLines.length
        : baseHeaderLine
    const theirsStartLine = dividerLine + 1
    const theirsEndLine = theirsStartLine + theirsLines.length

    return (
      <div
        className="conflict-region"
        key={`conflict-${id}`}
        ref={this.setConflictRef(id)}
      >
        <div className="conflict-region-header">
          <span className="conflict-region-title">
            Conflict {id + 1} of {totalConflicts}
          </span>
          {this.canResolve && (
            <div className="conflict-region-actions">
              <button
                type="button"
                className="conflict-action-button ours"
                disabled={this.state.isSaving}
                data-conflict-id={id}
                data-choice="ours"
                onClick={this.onResolutionButtonClick}
              >
                Accept Current{oursLabel ? ` (${oursLabel})` : ''}
              </button>
              <button
                type="button"
                className="conflict-action-button theirs"
                disabled={this.state.isSaving}
                data-conflict-id={id}
                data-choice="theirs"
                onClick={this.onResolutionButtonClick}
              >
                Accept Incoming{theirsLabel ? ` (${theirsLabel})` : ''}
              </button>
              <button
                type="button"
                className="conflict-action-button both"
                disabled={this.state.isSaving}
                data-conflict-id={id}
                data-choice="both"
                onClick={this.onResolutionButtonClick}
              >
                Accept Both
              </button>
            </div>
          )}
        </div>

        {this.renderCodeLine(
          startLine,
          `<<<<<<<${oursLabel ? ` ${oursLabel}` : ''}`,
          'conflict-line marker-ours',
          `c-${id}-ours-marker`
        )}

        {oursLines.map((line, i) =>
          this.renderCodeLine(
            oursStartLine + i,
            line,
            'conflict-line side-ours',
            `c-${id}-ours-${i}`
          )
        )}

        {baseLines.length > 0 && (
          <>
            {this.renderCodeLine(
              baseHeaderLine,
              '||||||| base',
              'conflict-line marker-base',
              `c-${id}-base-marker`
            )}
            {baseLines.map((line, i) =>
              this.renderCodeLine(
                baseHeaderLine + 1 + i,
                line,
                'conflict-line side-base',
                `c-${id}-base-${i}`
              )
            )}
          </>
        )}

        {this.renderCodeLine(
          dividerLine,
          '=======',
          'conflict-line marker-divider',
          `c-${id}-divider`
        )}

        {theirsLines.map((line, i) =>
          this.renderCodeLine(
            theirsStartLine + i,
            line,
            'conflict-line side-theirs',
            `c-${id}-theirs-${i}`
          )
        )}

        {this.renderCodeLine(
          theirsEndLine,
          `>>>>>>>${theirsLabel ? ` ${theirsLabel}` : ''}`,
          'conflict-line marker-theirs',
          `c-${id}-theirs-marker`
        )}
      </div>
    )
  }

  private renderCodeLine(
    lineNumber: number,
    text: string,
    className: string,
    key: string
  ) {
    return (
      <div className={className} key={key}>
        <span className="conflict-line-number">{lineNumber}</span>
        <span className="conflict-line-content">{text || ' '}</span>
      </div>
    )
  }
}
