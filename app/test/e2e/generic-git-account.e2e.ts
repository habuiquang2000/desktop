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

test.describe('External Git account login (packaged)', () => {
  test('can add and remove a GitLab account from Preferences -> Accounts', async () => {
    const executablePath = getPackagedExecutablePath()
    if (!fs.existsSync(executablePath)) {
      throw new Error(
        `Packaged executable not found at ${executablePath}. Run npm run test:e2e:build:packaged first.`
      )
    }

    const userDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ghd-e2e-generic-account-')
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

      // Wait for Welcome or main app to render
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

      const openPreferences = () =>
        mainWindow.evaluate(() => {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          require('electron').ipcRenderer.emit(
            'menu-event',
            {},
            'show-preferences'
          )
        })

      await openPreferences()

      const preferencesDialog = mainWindow.locator('dialog#preferences')
      await expect(preferencesDialog).toBeVisible({ timeout: 10000 })

      const accountsTab = preferencesDialog.locator('button.tab-bar-item', {
        hasText: 'Accounts',
      })
      await accountsTab.click()

      await expect(
        preferencesDialog.locator('h2', { hasText: 'Other Git hosts' })
      ).toBeVisible()

      await preferencesDialog
        .locator('button', { hasText: 'Add Git account' })
        .click()

      const signInDialog = mainWindow.locator(
        'dialog#generic-git-account-sign-in'
      )
      await expect(signInDialog).toBeVisible({ timeout: 5000 })

      await expect(
        signInDialog.locator('input[placeholder="https://gitlab.com"]')
      ).toHaveValue('https://gitlab.com')

      await signInDialog.getByLabel('Username').fill('e2e-gitlab-user')
      await signInDialog
        .getByLabel('Personal Access Token / Password')
        .fill('glpat-e2e-token')

      await signInDialog.locator('button[type="submit"]').click()

      await expect(signInDialog).toBeHidden({ timeout: 5000 })

      // Re-open Preferences -> Accounts and verify the account is listed
      await openPreferences()
      await expect(preferencesDialog).toBeVisible({ timeout: 10000 })
      await accountsTab.click()

      await expect(
        preferencesDialog.locator('.name', { hasText: 'GitLab (gitlab.com)' })
      ).toBeVisible()
      await expect(
        preferencesDialog.locator('.login', { hasText: '@e2e-gitlab-user' })
      ).toBeVisible()

      // Sign out of the GitLab account
      const row = preferencesDialog.locator('.account-info', {
        hasText: '@e2e-gitlab-user',
      })
      await row.locator('button', { hasText: /sign out/i }).click()

      await expect(
        preferencesDialog.locator('.login', { hasText: '@e2e-gitlab-user' })
      ).toBeHidden({ timeout: 5000 })

      await preferencesDialog.locator('button[aria-label="Close"]').click()

      // Also verify GitLab Local (self-managed) preset and Clone -> URL sign-in link
      await mainWindow.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require('electron').ipcRenderer.emit(
          'menu-event',
          {},
          'clone-repository'
        )
      })
      const cloneDialog = mainWindow.locator('dialog.clone-repository')
      await expect(cloneDialog).toBeVisible({ timeout: 5000 })

      await cloneDialog
        .locator('button.tab-bar-item', { hasText: 'URL' })
        .click()
      await cloneDialog
        .locator('a', {
          hasText: 'Sign in to GitLab, GitLab Local, or another Git host',
        })
        .click()

      await expect(signInDialog).toBeVisible({ timeout: 5000 })
      await signInDialog.getByLabel('Git host').selectOption('gitlab-local')
      await signInDialog.getByLabel('Server address').fill('gitlab.local:8080')
      await signInDialog.getByLabel('Username').fill('local-gitlab-user')
      await signInDialog
        .getByLabel('Personal Access Token / Password')
        .fill('glpat-local-token')
      await signInDialog.locator('button[type="submit"]').click()

      await expect(signInDialog).toBeHidden({ timeout: 5000 })
      await cloneDialog.locator('button[aria-label="Close"]').click()

      await openPreferences()
      await expect(preferencesDialog).toBeVisible({ timeout: 10000 })
      await accountsTab.click()

      await expect(
        preferencesDialog.locator('.name', {
          hasText: 'GitLab (Self-Managed / Local) (gitlab.local:8080)',
        })
      ).toBeVisible()
      await expect(
        preferencesDialog.locator('.login', { hasText: '@local-gitlab-user' })
      ).toBeVisible()

      const localRow = preferencesDialog.locator('.account-info', {
        hasText: '@local-gitlab-user',
      })
      await localRow.locator('button', { hasText: /sign out/i }).click()
      await expect(
        preferencesDialog.locator('.login', { hasText: '@local-gitlab-user' })
      ).toBeHidden({ timeout: 5000 })

      await preferencesDialog.locator('button[aria-label="Close"]').click()
    } finally {
      await electronApp.close()
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  })
})
