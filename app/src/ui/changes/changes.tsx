import * as React from 'react'
import { DiffHeader } from '../diff/diff-header'
import { CodeEditor } from '../diff/code-editor'
import {
  ConflictSourceViewer,
  ConflictViewerMode,
} from '../diff/conflict-source-viewer'
import {
  DiffSelection,
  DiffType,
  IDiff,
  ImageDiffType,
  ITextDiff,
} from '../../models/diff'
import {
  AppFileStatusKind,
  isConflictWithMarkers,
  WorkingDirectoryFileChange,
} from '../../models/status'
import { Branch } from '../../models/branch'
import { PreMergeConflictSource } from '../../models/merge'
import { Repository } from '../../models/repository'
import { Dispatcher } from '../dispatcher'
import { SeamlessDiffSwitcher } from '../diff/seamless-diff-switcher'
import { PopupType } from '../../models/popup'

interface IChangesProps {
  readonly repository: Repository
  readonly file: WorkingDirectoryFileChange
  readonly diff: IDiff | null
  readonly dispatcher: Dispatcher
  readonly imageDiffType: ImageDiffType

  /** Whether a commit is in progress */
  readonly isCommitting: boolean
  readonly hideWhitespaceInDiff: boolean

  /**
   * Called when the user requests to open a binary file in an the
   * system-assigned application for said file type.
   */
  readonly onOpenBinaryFile: (fullPath: string) => void

  /** Called when the user requests to open a submodule. */
  readonly onOpenSubmodule: (fullPath: string) => void

  /**
   * Called when the user is viewing an image diff and requests
   * to change the diff presentation mode.
   */
  readonly onChangeImageDiffType: (type: ImageDiffType) => void

  /**
   * Whether we should show a confirmation dialog when the user
   * discards changes
   */
  readonly askForConfirmationOnDiscardChanges: boolean

  /**
   * Whether we should display side by side diffs.
   */
  readonly showSideBySideDiff: boolean

  /** Whether or not to show the diff check marks indicating inclusion in a commit */
  readonly showDiffCheckMarks: boolean

  /** Called when the user opens the diff options popover */
  readonly onDiffOptionsOpened: () => void

  /** Called when the user clicks or drags to pop out the diff */
  readonly onDetachDiff?: (screenX?: number, screenY?: number) => void

  /** Pre-merge conflict info for the selected file against a target branch */
  readonly preMergeConflict?: {
    readonly source: PreMergeConflictSource
    readonly oursBranch: Branch
    readonly theirsBranch: Branch
  } | null
}

interface IChangesState {
  readonly isCodeEditorMode: boolean
  readonly hasUnsavedEditorChanges: boolean
  readonly isConflictViewerMode: boolean
}

function isFileActiveConflictWithMarkers(
  file: WorkingDirectoryFileChange
): boolean {
  return (
    file.status.kind === AppFileStatusKind.Conflicted &&
    isConflictWithMarkers(file.status)
  )
}

export class Changes extends React.Component<IChangesProps, IChangesState> {
  private codeEditorRef = React.createRef<CodeEditor>()

  public constructor(props: IChangesProps) {
    super(props)
    this.state = {
      isCodeEditorMode: false,
      hasUnsavedEditorChanges: false,
      isConflictViewerMode: isFileActiveConflictWithMarkers(props.file),
    }
  }

  public componentDidUpdate(prevProps: IChangesProps) {
    if (prevProps.file.path !== this.props.file.path) {
      this.setState({
        hasUnsavedEditorChanges: false,
        isConflictViewerMode: isFileActiveConflictWithMarkers(this.props.file),
      })
    } else if (
      !isFileActiveConflictWithMarkers(prevProps.file) &&
      isFileActiveConflictWithMarkers(this.props.file)
    ) {
      this.setState({ isConflictViewerMode: true, isCodeEditorMode: false })
    }
  }

  private get canEditInCodeEditor(): boolean {
    if (this.props.file.status.kind === AppFileStatusKind.Deleted) {
      return false
    }

    const { diff } = this.props
    if (
      diff !== null &&
      (diff.kind === DiffType.Image ||
        diff.kind === DiffType.Binary ||
        diff.kind === DiffType.Submodule ||
        diff.kind === DiffType.Unrenderable)
    ) {
      return false
    }

    return true
  }

  private onToggleCodeEditor = () => {
    this.setState(prevState => ({
      isCodeEditorMode: !prevState.isCodeEditorMode,
      isConflictViewerMode: false,
      hasUnsavedEditorChanges: false,
    }))
  }

  private get canViewConflictSource(): boolean {
    return (
      isFileActiveConflictWithMarkers(this.props.file) ||
      this.props.preMergeConflict != null
    )
  }

  private onToggleConflictViewer = () => {
    this.setState(prevState => ({
      isConflictViewerMode: !prevState.isConflictViewerMode,
      isCodeEditorMode: false,
      hasUnsavedEditorChanges: false,
    }))
  }

  private onConflictResolved = () => {
    void this.props.dispatcher.refreshRepository(this.props.repository)
  }

  private onSaveCodeEditor = () => {
    void this.codeEditorRef.current?.save()
  }

  private onCodeEditorDirtyChange = (hasUnsavedEditorChanges: boolean) => {
    this.setState({ hasUnsavedEditorChanges })
  }

  private onCodeEditorSaved = () => {
    void this.props.dispatcher.refreshRepository(this.props.repository)
  }
  /**
   * Whether or not it's currently possible to change the line selection
   * of a diff. Changing selection is not possible while a commit is in
   * progress or if the user has opted to hide whitespace changes.
   */
  private get lineSelectionDisabled() {
    return this.props.isCommitting || this.props.hideWhitespaceInDiff
  }

  private onDiffLineIncludeChanged = (selection: DiffSelection) => {
    if (!this.lineSelectionDisabled) {
      const { repository, file } = this.props
      this.props.dispatcher.changeFileLineSelection(repository, file, selection)
    }
  }

  private onDiscardChanges = (
    diff: ITextDiff,
    diffSelection: DiffSelection
  ) => {
    if (this.lineSelectionDisabled) {
      return
    }

    if (this.props.askForConfirmationOnDiscardChanges) {
      this.props.dispatcher.showPopup({
        type: PopupType.ConfirmDiscardSelection,
        repository: this.props.repository,
        file: this.props.file,
        diff,
        selection: diffSelection,
      })
    } else {
      this.props.dispatcher.discardChangesFromSelection(
        this.props.repository,
        this.props.file.path,
        diff,
        diffSelection
      )
    }
  }

  private getConflictViewerMode(): ConflictViewerMode | null {
    if (isFileActiveConflictWithMarkers(this.props.file)) {
      return { kind: 'active-conflict' }
    }
    if (this.props.preMergeConflict != null) {
      return {
        kind: 'pre-merge-preview',
        oursBranch: this.props.preMergeConflict.oursBranch,
        theirsBranch: this.props.preMergeConflict.theirsBranch,
        source: this.props.preMergeConflict.source,
      }
    }
    return null
  }

  public render() {
    const canEdit = this.canEditInCodeEditor
    const canViewConflict = this.canViewConflictSource
    const conflictMode = this.getConflictViewerMode()
    const showConflictViewer =
      this.state.isConflictViewerMode &&
      canViewConflict &&
      conflictMode !== null
    const showCodeEditor =
      !showConflictViewer && this.state.isCodeEditorMode && canEdit

    return (
      <div className="diff-container">
        <DiffHeader
          path={this.props.file.path}
          status={this.props.file.status}
          diff={this.props.diff}
          showSideBySideDiff={this.props.showSideBySideDiff}
          onShowSideBySideDiffChanged={this.onShowSideBySideDiffChanged}
          hideWhitespaceInDiff={this.props.hideWhitespaceInDiff}
          onHideWhitespaceInDiffChanged={this.onHideWhitespaceInDiffChanged}
          onDiffOptionsOpened={this.props.onDiffOptionsOpened}
          canEditInCodeEditor={canEdit}
          isCodeEditorMode={showCodeEditor}
          hasUnsavedEditorChanges={this.state.hasUnsavedEditorChanges}
          onToggleCodeEditor={this.onToggleCodeEditor}
          onSaveCodeEditor={this.onSaveCodeEditor}
          canViewConflictSource={canViewConflict}
          isConflictViewerMode={showConflictViewer}
          preMergeConflictTargetBranch={
            this.props.preMergeConflict?.theirsBranch.name
          }
          onToggleConflictViewer={this.onToggleConflictViewer}
          onDetachDiff={this.props.onDetachDiff}
        />

        {showConflictViewer ? (
          <ConflictSourceViewer
            repository={this.props.repository}
            filePath={this.props.file.path}
            mode={conflictMode}
            onResolved={this.onConflictResolved}
          />
        ) : showCodeEditor ? (
          <CodeEditor
            ref={this.codeEditorRef}
            repository={this.props.repository}
            filePath={this.props.file.path}
            onDirtyChange={this.onCodeEditorDirtyChange}
            onSaved={this.onCodeEditorSaved}
          />
        ) : (
          <SeamlessDiffSwitcher
            repository={this.props.repository}
            imageDiffType={this.props.imageDiffType}
            file={this.props.file}
            readOnly={false}
            onIncludeChanged={this.onDiffLineIncludeChanged}
            onDiscardChanges={this.onDiscardChanges}
            diff={this.props.diff}
            hideWhitespaceInDiff={this.props.hideWhitespaceInDiff}
            showSideBySideDiff={this.props.showSideBySideDiff}
            showDiffCheckMarks={this.props.showDiffCheckMarks}
            askForConfirmationOnDiscardChanges={
              this.props.askForConfirmationOnDiscardChanges
            }
            onOpenBinaryFile={this.props.onOpenBinaryFile}
            onOpenSubmodule={this.props.onOpenSubmodule}
            onChangeImageDiffType={this.props.onChangeImageDiffType}
            onHideWhitespaceInDiffChanged={this.onHideWhitespaceInDiffChanged}
          />
        )}
      </div>
    )
  }

  private onShowSideBySideDiffChanged = (showSideBySideDiff: boolean) => {
    this.props.dispatcher.onShowSideBySideDiffChanged(showSideBySideDiff)
  }

  private onHideWhitespaceInDiffChanged = (hideWhitespaceInDiff: boolean) => {
    return this.props.dispatcher.onHideWhitespaceInChangesDiffChanged(
      hideWhitespaceInDiff,
      this.props.repository
    )
  }
}
