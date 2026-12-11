import { test, expect, dismissMoveToApplicationsDialog } from './e2e-fixtures'
import { smokeRepoFileName } from './test-helpers'

test.describe.configure({ mode: 'serial' })

test.describe('Search Features (Repo History, Quick Open, Search in Files)', () => {
  test('opens Quick Open palette with Ctrl/Cmd+E and switches to Search in Files', async ({
    page,
  }) => {
    await dismissMoveToApplicationsDialog(page)

    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'

    // Open Quick Open palette
    await page.keyboard.press(`${modifier}+e`)
    const quickOpen = page.locator('#quick-open-dialog')
    await expect(quickOpen).toBeVisible({ timeout: 10_000 })

    const quickOpenInput = quickOpen.locator('.quick-open-input')
    await quickOpenInput.fill('>Search in Files')
    await expect(
      quickOpen.locator('.quick-open-item-title', { hasText: 'Search in Files' })
    ).toBeVisible()

    // Press Enter to jump to Search in Files tab
    await quickOpenInput.press('Enter')
    await expect(quickOpen).toBeHidden()

    // Search tab should now be active
    const searchInput = page.locator('.repository-search-sidebar .search-input')
    await expect(searchInput).toBeVisible({ timeout: 10_000 })

    // Search for text in smoke repo
    await searchInput.fill('smoke')
    await searchInput.press('Enter')

    const fileGroup = page.locator('.search-file-group', {
      hasText: smokeRepoFileName,
    })
    await expect(fileGroup).toBeVisible({ timeout: 10_000 })

    // Click first match row and verify preview opens
    const firstMatch = fileGroup.locator('.search-match-row').first()
    await firstMatch.click()

    const preview = page.locator('.repository-search-preview')
    await expect(preview.locator('.path-text')).toContainText(smokeRepoFileName)
    await expect(preview.locator('.search-preview-line.active')).toBeVisible()
  })

  test('records repository search history and opens quick-choose dropdown', async ({
    page,
  }) => {
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'

    // Open repository list foldout
    await page.keyboard.press(`${modifier}+t`)
    const filterInput = page.locator(
      '.repository-list .filter-list-filter-field input'
    )
    await expect(filterInput).toBeVisible({ timeout: 10_000 })

    // Type a search query and press Enter to record it in history
    await filterInput.fill('smoke')
    await filterInput.press('Enter')

    // Clear filter so chips appear
    await filterInput.fill('')
    const historyChip = page.locator('.repository-search-history-chip', {
      hasText: 'smoke',
    })
    await expect(historyChip).toBeVisible({ timeout: 5_000 })

    // Open quick-choose history dropdown via toggle button
    const toggleBtn = page.locator('.search-history-toggle-button')
    await expect(toggleBtn).toBeVisible()
    await toggleBtn.click()

    const dropdown = page.locator('.repository-search-history-dropdown')
    await expect(dropdown).toBeVisible()
    await expect(
      dropdown.locator('.repository-search-history-dropdown-text', {
        hasText: 'smoke',
      })
    ).toBeVisible()

    // Close foldout
    await page.keyboard.press('Escape')
  })
})
