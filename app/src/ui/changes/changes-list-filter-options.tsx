import * as React from 'react'
import {
  Popover,
  PopoverAnchorPosition,
  PopoverDecoration,
} from '../lib/popover'
import {
  countActiveFilterOptions,
  hasActiveFilters,
} from './filter-changes-logic'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { IFileListFilterState } from '../../lib/app-state'
import { Checkbox, CheckboxValue } from '../lib/checkbox'
import memoizeOne from 'memoize-one'
import { Button } from '../lib/button'
import classNames from 'classnames'
import { IChangesListItem } from './filter-changes-list'
import { WorkingDirectoryStatus } from '../../models/status'
import { TextArea } from '../lib/text-area'
import { LinkButton } from '../lib/link-button'
import {
  DefaultExcludePatterns,
  formatExcludePatternsText,
  matchesExcludePatterns,
  parseExcludePatternsText,
} from '../../lib/stores/helpers/default-exclude-storage'

interface IChangesListFilterOptionsProps {
  readonly fileListFilter: IFileListFilterState
  readonly filteredItems: Map<string, IChangesListItem>
  readonly workingDirectory: WorkingDirectoryStatus
  readonly defaultExcludeEnabled: boolean
  readonly defaultExcludePatterns: ReadonlyArray<string>
  readonly onToggleDefaultExclude: () => void
  readonly onUpdateDefaultExcludePatterns: (
    patterns: ReadonlyArray<string>
  ) => void
  readonly onFilterToIncludedInCommit: () => void
  readonly onFilterExcludedFiles: () => void
  readonly onFilterDeletedFiles: () => void
  readonly onFilterModifiedFiles: () => void
  readonly onFilterNewFiles: () => void
  readonly onClearAllFilters: () => void
}

interface IChangesListFilterOptionsState {
  readonly isFilterOptionsOpen: boolean
  readonly isEditingDefaultExcludes: boolean
  readonly defaultExcludesDraft: string
}

/**
 * Component to render filter options for the changes list.
 *
 * Allows users to filter files based on their status (new, modified, deleted, etc.)
 * and includes a button to clear all filters.
 */
export class ChangesListFilterOptions extends React.Component<
  IChangesListFilterOptionsProps,
  IChangesListFilterOptionsState
> {
  private getFilterCounts = memoizeOne(
    (
      wd: WorkingDirectoryStatus,
      filteredItems: Map<string, IChangesListItem>
    ) => {
      const counts = {
        newFilesCount: 0,
        modifiedFilesCount: 0,
        deletedFilesCount: 0,
        includedFilesCount: 0,
        excludedFilesCount: 0,
      }

      Array.from(filteredItems.values()).forEach(v => {
        const file = wd.findFileWithID(v.id)
        if (file) {
          if (file.isNew() || file.isUntracked()) {
            counts.newFilesCount++
          }
          if (file.isModified()) {
            counts.modifiedFilesCount++
          }
          if (file.isDeleted()) {
            counts.deletedFilesCount++
          }
          if (file.isIncludedInCommit()) {
            counts.includedFilesCount++
          }
          if (file.isExcludedFromCommit()) {
            counts.excludedFilesCount++
          }
        }
      })

      return counts
    }
  )

  private filterOptionsButtonRef: HTMLButtonElement | null = null

  private getDefaultExcludedFilesCount = memoizeOne(
    (wd: WorkingDirectoryStatus, patterns: ReadonlyArray<string>): number => {
      return wd.files.filter(file =>
        matchesExcludePatterns(file.path, patterns)
      ).length
    }
  )

  public constructor(props: IChangesListFilterOptionsProps) {
    super(props)

    this.state = {
      isFilterOptionsOpen: false,
      isEditingDefaultExcludes: false,
      defaultExcludesDraft: formatExcludePatternsText(
        props.defaultExcludePatterns
      ),
    }
  }

  private closeFilterOptions = () => {
    this.setState({
      isFilterOptionsOpen: false,
      isEditingDefaultExcludes: false,
    })
  }

  private onToggleEditDefaultExcludes = () => {
    this.setState(prevState => ({
      isEditingDefaultExcludes: !prevState.isEditingDefaultExcludes,
      defaultExcludesDraft: formatExcludePatternsText(
        this.props.defaultExcludePatterns
      ),
    }))
  }

  private onDefaultExcludesDraftChanged = (value: string) => {
    this.setState({ defaultExcludesDraft: value })
  }

  private onSaveDefaultExcludes = () => {
    const patterns = parseExcludePatternsText(this.state.defaultExcludesDraft)
    this.props.onUpdateDefaultExcludePatterns(patterns)
    this.setState({
      isEditingDefaultExcludes: false,
      defaultExcludesDraft: formatExcludePatternsText(patterns),
    })
  }

  private onResetDefaultExcludes = () => {
    this.props.onUpdateDefaultExcludePatterns(DefaultExcludePatterns)
    this.setState({
      defaultExcludesDraft: formatExcludePatternsText(DefaultExcludePatterns),
    })
  }

  private onFilterToIncludedInCommit = () => {
    this.props.onFilterToIncludedInCommit()
    this.closeFilterOptions()
  }

  private onFilterExcludedFiles = () => {
    this.props.onFilterExcludedFiles()
    this.closeFilterOptions()
  }

  private onFilterDeletedFiles = () => {
    this.props.onFilterDeletedFiles()
    this.closeFilterOptions()
  }

  private onFilterModifiedFiles = () => {
    this.props.onFilterModifiedFiles()
    this.closeFilterOptions()
  }

  private onFilterNewFiles = () => {
    this.props.onFilterNewFiles()
    this.closeFilterOptions()
  }

  private onClearAllFilters = () => {
    this.props.onClearAllFilters()
    this.closeFilterOptions()
  }

  // Opens the filter options popover, or closes it if it's already open.
  private toggleFilterOptionsOpen = () => {
    this.setState(prevState => ({
      isFilterOptionsOpen: !prevState.isFilterOptionsOpen,
    }))
  }

  private renderFilterOptions() {
    // Check if any filters are active
    const filtersActive = hasActiveFilters(this.props.fileListFilter)

    const {
      newFilesCount,
      modifiedFilesCount,
      deletedFilesCount,
      excludedFilesCount,
      includedFilesCount,
    } = this.getFilterCounts(
      this.props.workingDirectory,
      this.props.filteredItems
    )

    const defaultExcludedFilesCount = this.getDefaultExcludedFilesCount(
      this.props.workingDirectory,
      this.props.defaultExcludePatterns
    )

    return (
      <Popover
        className="filter-popover"
        ariaLabelledby="filter-options-header"
        anchor={this.filterOptionsButtonRef}
        anchorPosition={PopoverAnchorPosition.BottomRight}
        decoration={PopoverDecoration.Balloon}
        onMousedownOutside={this.closeFilterOptions}
        onClickOutside={this.closeFilterOptions}
      >
        <div className="filter-popover-header">
          <h3 id="filter-options-header">Filter Options</h3>
          <button
            className="close"
            onClick={this.closeFilterOptions}
            aria-label="Close"
          >
            <Octicon symbol={octicons.x} />
          </button>
        </div>
        <div className="filter-options">
          <Checkbox
            value={
              this.props.fileListFilter.isIncludedInCommit
                ? CheckboxValue.On
                : CheckboxValue.Off
            }
            onChange={this.onFilterToIncludedInCommit}
            label={`Included in commit (${includedFilesCount})`}
          />
          <Checkbox
            value={
              this.props.fileListFilter.isExcludedFromCommit
                ? CheckboxValue.On
                : CheckboxValue.Off
            }
            onChange={this.onFilterExcludedFiles}
            label={`Excluded from commit (${excludedFilesCount})`}
          />
          <Checkbox
            value={
              this.props.fileListFilter.isNewFile
                ? CheckboxValue.On
                : CheckboxValue.Off
            }
            onChange={this.onFilterNewFiles}
            label={`New files (${newFilesCount})`}
          />
          <Checkbox
            value={
              this.props.fileListFilter.isModifiedFile
                ? CheckboxValue.On
                : CheckboxValue.Off
            }
            onChange={this.onFilterModifiedFiles}
            label={`Modified files (${modifiedFilesCount})`}
          />
          <Checkbox
            value={
              this.props.fileListFilter.isDeletedFile
                ? CheckboxValue.On
                : CheckboxValue.Off
            }
            onChange={this.onFilterDeletedFiles}
            label={`Deleted files (${deletedFilesCount})`}
          />
          <div className="default-exclude-section">
            <div className="default-exclude-row">
              <Checkbox
                value={
                  this.props.defaultExcludeEnabled
                    ? CheckboxValue.On
                    : CheckboxValue.Off
                }
                onChange={this.props.onToggleDefaultExclude}
                label={`Default exclude (${defaultExcludedFilesCount})`}
              />
              <LinkButton
                className="edit-excludes-button"
                onClick={this.onToggleEditDefaultExcludes}
              >
                {this.state.isEditingDefaultExcludes ? 'Cancel' : 'Edit'}
              </LinkButton>
            </div>
            {this.state.isEditingDefaultExcludes && (
              <div className="default-exclude-editor">
                <TextArea
                  rows={5}
                  textareaClassName="default-exclude-textarea"
                  placeholder="One folder, path, or extension per line (e.g. .agents, *.xlsx)"
                  value={this.state.defaultExcludesDraft}
                  onValueChanged={this.onDefaultExcludesDraftChanged}
                />
                <div className="default-exclude-editor-actions">
                  <Button onClick={this.onResetDefaultExcludes}>Reset</Button>
                  <Button type="submit" onClick={this.onSaveDefaultExcludes}>
                    Save
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
        {filtersActive && (
          <div className="filter-options-footer">
            <Button onClick={this.onClearAllFilters}>Clear filters</Button>
          </div>
        )}
      </Popover>
    )
  }

  private onFilterOptionsButtonRef = (buttonRef: HTMLButtonElement | null) => {
    this.filterOptionsButtonRef = buttonRef
  }

  public render() {
    const activeFiltersCount = countActiveFilterOptions(
      this.props.fileListFilter
    )
    const hasActiveFilters = activeFiltersCount > 0
    const buttonTextLabel = `Filter Options ${
      hasActiveFilters ? `(${activeFiltersCount} applied)` : ''
    }`

    return (
      <>
        <Button
          className={classNames('filter-button', {
            active: hasActiveFilters,
          })}
          onClick={this.toggleFilterOptionsOpen}
          ariaExpanded={this.state.isFilterOptionsOpen}
          onButtonRef={this.onFilterOptionsButtonRef}
          tooltip={buttonTextLabel}
          ariaLabel={buttonTextLabel}
        >
          <span>
            <Octicon symbol={octicons.filter} />
          </span>
          {hasActiveFilters ? (
            <span className="active-badge">
              <div className="badge-bg">
                <div className="badge"></div>
              </div>
            </span>
          ) : null}
          <Octicon symbol={octicons.triangleDown} />
        </Button>
        {this.state.isFilterOptionsOpen && this.renderFilterOptions()}
      </>
    )
  }
}
