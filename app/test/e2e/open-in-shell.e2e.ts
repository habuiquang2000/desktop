/* eslint-disable no-sync */

import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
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

test.describe('Open in shell (packaged)', () => {
  test('falls back to an available shell instead of crashing when GNOME Terminal is missing', async () => {
    const executablePath = getPackagedExecutablePath()
    if (!fs.existsSync(executablePath)) {
      throw new Error(
        `Packaged executable not found at ${executablePath}. Run npm run build:prod first.`
      )
    }

    const userDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ghd-e2e-open-in-shell-userdata-')
    )
    const repoDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ghd-e2e-open-in-shell-repo-')
    )

    execFileSync('git', ['init'], { cwd: repoDir })
    execFileSync('git', ['config', 'user.email', 'e2e@example.com'], {
      cwd: repoDir,
    })
    execFileSync('git', ['config', 'user.name', 'E2E Test'], { cwd: repoDir })
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# E2E Shell Test\n')
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir })
    execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: repoDir })

    const electronApp = await electron.launch({
      executablePath,
      args: [`--user-data-dir=${userDataDir}`, `--cli-open=${repoDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DESKTOP_DISABLE_UPDATES: '1',
      },
    })

    try {
      const mainWindow = await electronApp.firstWindow()
      await mainWindow.waitForLoadState('domcontentloaded')

      const pageErrors: string[] = []
      mainWindow.on('pageerror', err => pageErrors.push(err.message))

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

      // 1. Open Preferences -> Integrations and check the selected shell
      await emitMenuEvent('show-preferences')
      await mainWindow.waitForSelector('#preferences', {
        state: 'visible',
        timeout: 10000,
      })

      await mainWindow.locator('#preferences-tab-integrations').click()
      const shellSelect = mainWindow.locator('#preferences select').nth(1)
      await expect(shellSelect).toBeVisible({ timeout: 5000 })

      const selectedShellValue = await shellSelect.inputValue()
      if (
        !fs.existsSync('/usr/bin/gnome-terminal') &&
        process.platform === 'linux'
      ) {
        expect(selectedShellValue).not.toBe('GNOME Terminal')
      }

      // Close Preferences
      await mainWindow.locator('#preferences button:has-text("Save")').click()
      await mainWindow.waitForSelector('#preferences', {
        state: 'hidden',
        timeout: 5000,
      })

      // 2. Trigger "Open in shell" and ensure no undefined 'path' error dialog appears
      await emitMenuEvent('open-working-directory')
      await mainWindow.waitForTimeout(1000)

      const shellErrorDialog = mainWindow.locator('#shell-error')
      const appErrorDialog = mainWindow.locator('#app-error')
      await expect(shellErrorDialog).toHaveCount(0)
      await expect(appErrorDialog).toHaveCount(0)
      expect(pageErrors).toEqual([])
    } finally {
      await electronApp.close().catch(() => {})
      fs.rmSync(userDataDir, { recursive: true, force: true })
      fs.rmSync(repoDir, { recursive: true, force: true })
    }
  })
})
