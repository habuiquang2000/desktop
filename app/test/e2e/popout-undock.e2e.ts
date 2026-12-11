import { test, expect, dismissMoveToApplicationsDialog } from './e2e-fixtures'
import { smokeRepoFileName, smokeRepoPath } from './test-helpers'
import type { Page } from '@playwright/test'

test.describe('GitHub Desktop - Photoshop-style Undocking & Docking', () => {
  test('tears off Repository Sidebar live, shows blue dock zone, docks right, and detaches Diff View', async ({
    app,
    mainWindow: page,
  }) => {
    await page.waitForFunction(
      () =>
        (document.getElementById('desktop-app-container')?.innerHTML.length ??
          0) > 100,
      null,
      { timeout: 30000 }
    )

    // Complete welcome flow if shown
    const skipButton = page.locator('a.skip-button')
    if (await skipButton.isVisible({ timeout: 5000 }).catch(() => false)) {
      await skipButton.click()
      const nameInput = page.locator('input[placeholder="Your Name"]')
      await nameInput.waitFor({ state: 'visible', timeout: 15000 })
      if ((await nameInput.inputValue()) === '') {
        await nameInput.fill('E2E User')
      }
      const emailInput = page.locator(
        'input[placeholder="your-email@example.com"]'
      )
      if ((await emailInput.inputValue()) === '') {
        await emailInput.fill('e2e@example.com')
      }
      await page.locator('button:has-text("Finish")').click()
      await page.waitForSelector('#welcome', {
        state: 'hidden',
        timeout: 15000,
      })
    }

    await dismissMoveToApplicationsDialog(page)

    // Ensure smoke test repository is open
    const repoFile = page
      .locator(`//*[contains(normalize-space(), "${smokeRepoFileName}")]`)
      .first()
    const addButton = page
      .locator(
        '//*[contains(normalize-space(), "Add an Existing Repository from your Local Drive") or contains(normalize-space(), "Add an Existing Repository from your local drive")]'
      )
      .first()
    const addRepositoryDialog = page.locator('dialog#add-existing-repository')

    await Promise.race([
      repoFile.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
      addRepositoryDialog
        .waitFor({ state: 'visible', timeout: 15000 })
        .catch(() => {}),
      addButton.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    ])

    if (!(await repoFile.isVisible().catch(() => false))) {
      if (!(await addRepositoryDialog.isVisible().catch(() => false))) {
        await addButton.click()
      }
      await addRepositoryDialog.waitFor({ state: 'visible', timeout: 15000 })
      const pathInput = addRepositoryDialog.locator(
        'input[placeholder="repository path"]'
      )
      await pathInput.waitFor({ state: 'visible', timeout: 15000 })
      if ((await pathInput.inputValue()) !== smokeRepoPath) {
        await pathInput.fill(smokeRepoPath)
      }
      await addRepositoryDialog
        .locator(
          'button:has-text("Add Repository"), button:has-text("Add repository")'
        )
        .click()
    }

    await repoFile.waitFor({ state: 'visible', timeout: 15000 })
    await repoFile.click()

    // Wait for repository view to mount
    const sidebarBar = page.locator('.sidebar-tab-bar-container')
    await sidebarBar.waitFor({ state: 'visible', timeout: 20000 })

    const barBox = await sidebarBar.boundingBox()
    expect(barBox).not.toBeNull()

    const startX = barBox!.x + barBox!.width / 2
    const startY = barBox!.y + barBox!.height / 2

    const viewport = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }))

    try {
      // Start dragging Sidebar tab bar and tear it off live
      const popupPromise = app.waitForEvent('window', { timeout: 15000 })
      await page.mouse.move(startX, startY)
      await page.mouse.down()
      // Move past 14px tear-off threshold into center-neutral area
      await page.mouse.move(startX + 120, startY + 140, { steps: 10 })

      const floatingPage: Page = await popupPromise
      await floatingPage.waitForLoadState('domcontentloaded')

      // Verify floating window has slim Photoshop-style header and content
      await expect(
        floatingPage.locator('.floating-undocked-panel .floating-panel-header')
      ).toBeVisible({ timeout: 10000 })

      // Verify main window collapsed the detached sidebar slot
      await expect(
        page.locator('.repository-sidebar-panel.detached-panel-container')
      ).toBeHidden()

      // While still holding mouse down, drag over the Right dock zone of main window
      await page.mouse.move(viewport.width - 24, viewport.height / 2, {
        steps: 10,
      })

      const rightDockGuide = page.locator(
        '.photoshop-dock-overlay .dock-zone-right.active'
      )
      await expect(rightDockGuide).toBeVisible({ timeout: 5000 })
      await expect(rightDockGuide).toContainText(
        'Dock Repository Sidebar Right'
      )

      // Release mouse to dock Sidebar onto the Right side
      await page.mouse.up()

      await expect.poll(() => app.windows().length, { timeout: 10000 }).toBe(1)

      await expect(page.locator('#repository')).toHaveClass(
        /sidebar-dock-right/
      )

      // Now test detaching Diff View and docking back via Escape
      const diffBar = page.locator('.diff-header.draggable-panel-bar')
      if (await diffBar.isVisible({ timeout: 5000 }).catch(() => false)) {
        const diffBox = await diffBar.boundingBox()
        expect(diffBox).not.toBeNull()

        const diffPopupPromise = app.waitForEvent('window', { timeout: 15000 })
        await page.mouse.move(
          diffBox!.x + diffBox!.width / 2,
          diffBox!.y + diffBox!.height / 2
        )
        await page.mouse.down()
        await page.mouse.move(
          diffBox!.x + diffBox!.width / 2,
          diffBox!.y + 180,
          { steps: 10 }
        )
        const diffFloating: Page = await diffPopupPromise
        await page.mouse.up()

        await expect(
          diffFloating.locator('.floating-undocked-panel .floating-title-text')
        ).toContainText('Diff View')

        // Press Escape in the floating Diff window to dock back
        await diffFloating.keyboard.press('Escape')
        await expect
          .poll(() => app.windows().length, { timeout: 10000 })
          .toBe(1)
      }
    } finally {
      await page.mouse.up().catch(() => {})
      for (const win of app.windows()) {
        if (win !== page) {
          await win.close().catch(() => {})
        }
      }
    }
  })
})
