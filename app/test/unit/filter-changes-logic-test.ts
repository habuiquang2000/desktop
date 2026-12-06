import { describe, it } from 'node:test'
import assert from 'node:assert'
import { AppFileStatusKind } from '../../src/models/status'
import { DiffSelectionType } from '../../src/models/diff'
import { WorkingDirectoryFileChange } from '../../src/models/status'
import { DiffSelection } from '../../src/models/diff'
import {
  applyFilterOptions,
  isCommittingFileHiddenByFilter,
  getNoResultsMessage,
  hasActiveFilters,
  applyFilters,
  sortFilesByCheckedMode,
} from '../../src/ui/changes/filter-changes-logic'
import { IFileListFilterState } from '../../src/lib/app-state'
import { IChangesListItem } from '../../src/ui/changes/filter-changes-list'
import {
  DefaultExcludePatterns,
  matchesExcludePatterns,
  parseExcludePatternsText,
} from '../../src/lib/stores/helpers/default-exclude-storage'

// Helper function to create a test file
function createTestFile(
  path: string,
  kind:
    | AppFileStatusKind.New
    | AppFileStatusKind.Modified
    | AppFileStatusKind.Deleted,
  selectionType: DiffSelectionType
): WorkingDirectoryFileChange {
  const selection =
    selectionType === DiffSelectionType.Partial
      ? DiffSelection.fromInitialSelection(
          DiffSelectionType.All
        ).withLineSelection(0, false)
      : DiffSelection.fromInitialSelection(
          selectionType as DiffSelectionType.All | DiffSelectionType.None
        )
  return new WorkingDirectoryFileChange(path, { kind }, selection)
}

// Helper function to create a test changes list item
function createTestItem(
  path: string,
  status:
    | AppFileStatusKind.New
    | AppFileStatusKind.Modified
    | AppFileStatusKind.Deleted,
  selectionType: DiffSelectionType
): IChangesListItem {
  const change = createTestFile(path, status, selectionType)
  return {
    id: path,
    text: [path],
    change,
  }
}

describe('filter-changes-logic', () => {
  describe('applyFilterOptions', () => {
    describe('when no filters are active', () => {
      it('should show all files', () => {
        const filters: IFileListFilterState = {
          filterText: '',
          isIncludedInCommit: false,
          isExcludedFromCommit: false,
          isNewFile: false,
          isModifiedFile: false,
          isDeletedFile: false,
        }

        const newFile = createTestItem(
          'new.txt',
          AppFileStatusKind.New,
          DiffSelectionType.All
        )
        const modifiedFile = createTestItem(
          'modified.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        )
        const deletedFile = createTestItem(
          'deleted.txt',
          AppFileStatusKind.Deleted,
          DiffSelectionType.All
        )

        assert.equal(applyFilterOptions(newFile, filters), true)
        assert.equal(applyFilterOptions(modifiedFile, filters), true)
        assert.equal(applyFilterOptions(deletedFile, filters), true)
      })
    })

    describe('when using AND logic', () => {
      it('should show files matching ALL active filters', () => {
        const filters: IFileListFilterState = {
          filterText: '',
          isIncludedInCommit: true,
          isExcludedFromCommit: false,
          isNewFile: true,
          isModifiedFile: false,
          isDeletedFile: false,
        }

        // Staged new file - matches both filters
        const stagedNewFile = createTestItem(
          'staged-new.txt',
          AppFileStatusKind.New,
          DiffSelectionType.All
        )
        // Unstaged new file - doesn't match included filter
        const unstagedNewFile = createTestItem(
          'unstaged-new.txt',
          AppFileStatusKind.New,
          DiffSelectionType.None
        )
        // Staged modified file - doesn't match new file filter
        const stagedModifiedFile = createTestItem(
          'staged-modified.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        )

        assert.equal(applyFilterOptions(stagedNewFile, filters), true)
        assert.equal(applyFilterOptions(unstagedNewFile, filters), false)
        assert.equal(applyFilterOptions(stagedModifiedFile, filters), false)
      })

      it('should handle conflicting filters correctly', () => {
        const filters: IFileListFilterState = {
          filterText: '',
          isIncludedInCommit: true,
          isExcludedFromCommit: true, // Both can't be true at same time
          isNewFile: false,
          isModifiedFile: false,
          isDeletedFile: false,
        }

        const stagedFile = createTestItem(
          'staged.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        )
        const unstagedFile = createTestItem(
          'unstaged.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.None
        )

        // No file can be both staged and unstaged
        assert.equal(applyFilterOptions(stagedFile, filters), false)
        assert.equal(applyFilterOptions(unstagedFile, filters), false)
      })

      it('should treat untracked files as new files', () => {
        const filters: IFileListFilterState = {
          filterText: '',
          isIncludedInCommit: false,
          isExcludedFromCommit: false,
          isNewFile: true,
          isModifiedFile: false,
          isDeletedFile: false,
        }

        const untrackedFile = {
          id: 'untracked.txt',
          text: ['untracked.txt'],
          change: new WorkingDirectoryFileChange(
            'untracked.txt',
            { kind: AppFileStatusKind.Untracked },
            DiffSelection.fromInitialSelection(DiffSelectionType.None)
          ),
        }

        assert.equal(applyFilterOptions(untrackedFile, filters), true)
      })

      it('should match excluded files when excluded filter is active', () => {
        const filters: IFileListFilterState = {
          filterText: '',
          isIncludedInCommit: false,
          isExcludedFromCommit: true,
          isNewFile: false,
          isModifiedFile: false,
          isDeletedFile: false,
        }

        const excludedFile = createTestItem(
          'excluded.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.None
        )
        const includedFile = createTestItem(
          'included.txt',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        )

        assert.equal(applyFilterOptions(excludedFile, filters), true)
        assert.equal(applyFilterOptions(includedFile, filters), false)
      })
    })
  })

  describe('isCommittingFileHiddenByFilter', () => {
    it('should return false when no filters are active', () => {
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      const fileIds = ['file1', 'file2']
      const filteredItems = new Map([
        ['file1', {} as IChangesListItem],
        ['file2', {} as IChangesListItem],
      ])

      assert.equal(
        isCommittingFileHiddenByFilter(fileIds, filteredItems, 2, filters),
        false
      )
    })

    it('should return true when committing files not in filtered list', () => {
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: true,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      const fileIds = ['file1', 'file2', 'file3']
      const filteredItems = new Map([
        ['file1', {} as IChangesListItem],
        ['file2', {} as IChangesListItem],
      ])

      assert.equal(
        isCommittingFileHiddenByFilter(fileIds, filteredItems, 5, filters),
        true
      )
    })

    it('should return false when all files remain visible after filtering', () => {
      const filters: IFileListFilterState = {
        filterText: 'src',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: true,
        isDeletedFile: false,
      }

      const fileIds = ['file1', 'file2']
      const filteredItems = new Map([
        ['file1', {} as IChangesListItem],
        ['file2', {} as IChangesListItem],
      ])

      assert.equal(
        isCommittingFileHiddenByFilter(fileIds, filteredItems, 2, filters),
        false
      )
    })
  })

  describe('getNoResultsMessage', () => {
    it('should return undefined when no filters active', () => {
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      assert.equal(getNoResultsMessage(filters), undefined)
    })

    it('should return message with text filter', () => {
      const filters: IFileListFilterState = {
        filterText: 'test',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      const message = getNoResultsMessage(filters)
      assert(message?.includes('"test"'))
    })

    it('should return message with multiple filters', () => {
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: true,
        isExcludedFromCommit: false,
        isNewFile: true,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      const message = getNoResultsMessage(filters)
      assert(message?.includes('Included in commit'))
      assert(message?.includes('New files'))
    })

    it('should format three or more filters with commas and and', () => {
      const filters: IFileListFilterState = {
        filterText: 'src',
        isIncludedInCommit: true,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: true,
        isDeletedFile: true,
      }

      assert.equal(
        getNoResultsMessage(filters),
        `Sorry, I can't find any changed files matching the following filters: "src", Included in commit, Modified files, and Deleted files`
      )
    })
  })

  describe('hasActiveFilters', () => {
    it('should return false when no text or filter options are active', () => {
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      assert.equal(hasActiveFilters(filters), false)
    })

    it('should return true when either text or filter options are active', () => {
      assert.equal(
        hasActiveFilters({
          filterText: 'src',
          isIncludedInCommit: false,
          isExcludedFromCommit: false,
          isNewFile: false,
          isModifiedFile: false,
          isDeletedFile: false,
        }),
        true
      )

      assert.equal(
        hasActiveFilters({
          filterText: '',
          isIncludedInCommit: false,
          isExcludedFromCommit: false,
          isNewFile: false,
          isModifiedFile: true,
          isDeletedFile: false,
        }),
        true
      )
    })
  })

  describe('applyFilters', () => {
    it('should bypass filter logic when the changes filter is hidden', () => {
      const item = createTestItem(
        'deleted.txt',
        AppFileStatusKind.Deleted,
        DiffSelectionType.All
      )

      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: true,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      assert.equal(applyFilters(item, false, filters), true)
      assert.equal(applyFilters(item, true, filters), false)
    })
  })

  describe('sortFilesByCheckedMode', () => {
    it('preserves original order in default mode', () => {
      const files = [
        createTestFile(
          'a.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.None
        ),
        createTestFile(
          'b.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        ),
        createTestFile(
          'c.ts',
          AppFileStatusKind.New,
          DiffSelectionType.Partial
        ),
      ]

      const sorted = sortFilesByCheckedMode(files, 'default')
      assert.deepEqual(
        sorted.map(f => f.path),
        ['a.ts', 'b.ts', 'c.ts']
      )
    })

    it('puts checked and partially checked files first in checkedFirst mode', () => {
      const files = [
        createTestFile(
          'a.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.None
        ),
        createTestFile(
          'b.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        ),
        createTestFile('c.ts', AppFileStatusKind.New, DiffSelectionType.None),
        createTestFile(
          'd.ts',
          AppFileStatusKind.New,
          DiffSelectionType.Partial
        ),
      ]

      const sorted = sortFilesByCheckedMode(files, 'checkedFirst')
      assert.deepEqual(
        sorted.map(f => f.path),
        ['b.ts', 'd.ts', 'a.ts', 'c.ts']
      )
    })

    it('puts unchecked files first in uncheckedFirst mode', () => {
      const files = [
        createTestFile(
          'a.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.All
        ),
        createTestFile(
          'b.ts',
          AppFileStatusKind.Modified,
          DiffSelectionType.None
        ),
        createTestFile(
          'c.ts',
          AppFileStatusKind.New,
          DiffSelectionType.Partial
        ),
        createTestFile('d.ts', AppFileStatusKind.New, DiffSelectionType.None),
      ]

      const sorted = sortFilesByCheckedMode(files, 'uncheckedFirst')
      assert.deepEqual(
        sorted.map(f => f.path),
        ['b.ts', 'd.ts', 'a.ts', 'c.ts']
      )
    })
  })

  describe('default exclude patterns', () => {
    it('matches default excluded folders and nested paths', () => {
      assert.equal(
        matchesExcludePatterns('.agents/skills/foo.md', DefaultExcludePatterns),
        true
      )
      assert.equal(
        matchesExcludePatterns(
          'packages/app/.codex/config.json',
          DefaultExcludePatterns
        ),
        true
      )
      assert.equal(
        matchesExcludePatterns('ai/notes.md', DefaultExcludePatterns),
        true
      )
      assert.equal(
        matchesExcludePatterns(
          '.obsidian/workspace.json',
          DefaultExcludePatterns
        ),
        true
      )
      assert.equal(
        matchesExcludePatterns(
          'codex_knowledge_archive/doc.md',
          DefaultExcludePatterns
        ),
        true
      )
      assert.equal(
        matchesExcludePatterns(
          'graphify-out/graph.json',
          DefaultExcludePatterns
        ),
        true
      )
      assert.equal(
        matchesExcludePatterns('src/app.ts', DefaultExcludePatterns),
        false
      )
    })

    it('parses and normalizes custom exclude patterns text', () => {
      const parsed = parseExcludePatternsText(
        '  .agents/ \n\n  /ai/notes  \n.agents\n*.log\n'
      )
      assert.deepEqual(parsed, ['.agents', 'ai/notes', '*.log'])
    })

    it('supports wildcard glob patterns and extension patterns', () => {
      assert.equal(matchesExcludePatterns('debug.log', ['*.log']), true)
      assert.equal(matchesExcludePatterns('src/debug.log', ['*.log']), true)
      assert.equal(matchesExcludePatterns('src/DEBUG.LOG', ['*.log']), true)
      assert.equal(
        matchesExcludePatterns('BANG_MAPPING_DATA.xlsx', ['.xlsx']),
        true
      )
      assert.equal(
        matchesExcludePatterns('BANG_MAPPING_DATA.XLSX', ['.xlsx']),
        true
      )
      assert.equal(
        matchesExcludePatterns('src/app.ts', ['*.log', '.xlsx']),
        false
      )
    })

    it('hides default-excluded files in applyFilters when enabled', () => {
      const excludedItem = createTestItem(
        '.agents/skill.md',
        AppFileStatusKind.New,
        DiffSelectionType.None
      )
      const normalItem = createTestItem(
        'src/index.ts',
        AppFileStatusKind.Modified,
        DiffSelectionType.None
      )
      const filters: IFileListFilterState = {
        filterText: '',
        isIncludedInCommit: false,
        isExcludedFromCommit: false,
        isNewFile: false,
        isModifiedFile: false,
        isDeletedFile: false,
      }

      assert.equal(
        applyFilters(excludedItem, true, filters, true, DefaultExcludePatterns),
        false
      )
      assert.equal(
        applyFilters(normalItem, true, filters, true, DefaultExcludePatterns),
        true
      )
      assert.equal(
        applyFilters(
          excludedItem,
          true,
          filters,
          false,
          DefaultExcludePatterns
        ),
        true
      )
    })
  })
})
