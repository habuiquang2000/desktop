/* eslint-disable no-sync */

import fs from 'fs'
import os from 'os'
import path from 'path'
import { test, expect, _electron as electron } from '@playwright/test'
import { getDistPath, getExecutableName } from '../../../script/dist-info'
import { getProductName } from '../../package-info'

function getPackagedExecutablePath(): string {
  const distPath = getDistPath()

  if (process.platform === 'darwin') {
    const productName = getProductName()
    return path.join(
      distPath,
      `${productName}.app`,
      'Contents',
      'MacOS',
      productName
    )
  }

  if (process.platform === 'win32') {
    return path.join(distPath, `${getExecutableName()}.exe`)
  }

  return path.join(distPath, getExecutableName())
}

test.describe('Gitignore visibility settings (packaged)', () => {
  test('can toggle gitignore templates in Settings and filter Create Repository dropdown', async () => {
    const executablePath = getPackagedExecutablePath()
    if (!fs.existsSync(executablePath)) {
      throw new Error(
        `Packaged executable not found at ${executablePath}. Run npm run build:prod first.`
      )
    }

    const userDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ghd-e2e-gitignore-visibility-')
    )

    const electronApp = await electron.launch({
      executablePath,
      args: [`--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DESKTOP_DISABLE_UPDATES: '1',
      },
    })

    try {
      const mainWindow = await electronApp.firstWindow()
      await mainWindow.waitForLoadState('domcontentloaded')

      const welcomeSkip = mainWindow.locator('button, a', {
        hasText: 'Skip this step',
      })
      await welcomeSkip
        .waitFor({ state: 'visible', timeout: 15000 })
        .catch(() => {})
      if (await welcomeSkip.isVisible()) {
        await welcomeSkip.click()
        const finishBtn = mainWindow.locator('button:has-text("Finish")')
        await finishBtn.waitFor({ state: 'visible', timeout: 5000 })
        await finishBtn.click()
        await mainWindow.waitForSelector('#welcome', {
          state: 'hidden',
          timeout: 15000,
        })
      }

      const emitMenuEvent = (name: string) =>
        mainWindow.evaluate(eventName => {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          require('electron').ipcRenderer.emit('menu-event', {}, eventName)
        }, name)

      // 1. Open Settings -> Git -> Gitignore and hide "Ada"
      await emitMenuEvent('show-preferences')
      await mainWindow.waitForSelector('#preferences', {
        state: 'visible',
        timeout: 10000,
      })

      await mainWindow.locator('#preferences-tab-git').click()
      await mainWindow
        .locator('.git-preferences .tab-bar button', { hasText: 'Gitignore' })
        .click()

      const filterInput = mainWindow.locator(
        '.gitignore-preferences-controls input[placeholder*="Filter"]'
      )
      await filterInput.waitFor({ state: 'visible', timeout: 5000 })
      await filterInput.fill('Ada')

      const adaCheckbox = mainWindow.locator(
        '.gitignore-visibility-list label',
        { hasText: /^Ada$/ }
      )
      await expect(adaCheckbox).toBeVisible()
      await adaCheckbox.click()

      await mainWindow.locator('#preferences button:has-text("Save")').click()
      await mainWindow.waitForSelector('#preferences', {
        state: 'hidden',
        timeout: 5000,
      })

      // 2. Open Create Repository and verify "Ada" is hidden while "Node" is visible
      await emitMenuEvent('create-repository')
      await mainWindow.waitForSelector('#create-repository', {
        state: 'visible',
        timeout: 10000,
      })

      const gitIgnoreSelect = mainWindow.locator('#create-repository select', {
        has: mainWindow.locator('option[value="Node"]'),
      })
      await expect(gitIgnoreSelect).toBeVisible()
      const optionsAfterHide = await gitIgnoreSelect
        .locator('option')
        .allTextContents()
      expect(optionsAfterHide).not.toContain('Ada')
      expect(optionsAfterHide).toContain('Node')

      await mainWindow
        .locator('#create-repository button:has-text("Cancel")')
        .click()
      await mainWindow.waitForSelector('#create-repository', {
        state: 'hidden',
        timeout: 5000,
      })

      // 3. Re-open Settings -> Git -> Gitignore, click "Show all", and verify "Ada" returns
      await emitMenuEvent('show-preferences')
      await mainWindow.waitForSelector('#preferences', {
        state: 'visible',
        timeout: 10000,
      })
      await mainWindow.locator('#preferences-tab-git').click()
      await mainWindow
        .locator('.git-preferences .tab-bar button', { hasText: 'Gitignore' })
        .click()

      await mainWindow
        .locator('.gitignore-preferences-controls button:has-text("Show all")')
        .click()
      await mainWindow.locator('#preferences button:has-text("Save")').click()
      await mainWindow.waitForSelector('#preferences', {
        state: 'hidden',
        timeout: 5000,
      })

      await emitMenuEvent('create-repository')
      await mainWindow.waitForSelector('#create-repository', {
        state: 'visible',
        timeout: 10000,
      })
      const optionsAfterShowAll = await gitIgnoreSelect
        .locator('option')
        .allTextContents()
      expect(optionsAfterShowAll).toContain('Ada')
      expect(optionsAfterShowAll).toContain('Node')
    } finally {
      await electronApp.close().catch(() => {})
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  })
})
