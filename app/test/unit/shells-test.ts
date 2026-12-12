import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  Default,
  findShellOrDefault,
  getAvailableShells,
  launchShell,
  Shell,
  ShellError,
} from '../../src/lib/shells'

describe('shells', () => {
  it('findShellOrDefault never returns undefined when at least one shell is available', async () => {
    const available = await getAvailableShells()
    if (available.length === 0) {
      await assert.rejects(
        () => findShellOrDefault(Default),
        (err: unknown) => err instanceof ShellError
      )
      return
    }

    const found = await findShellOrDefault(Default)
    assert.ok(found, 'Expected findShellOrDefault to return a shell')
    assert.ok(found.path, 'Expected returned shell to have a path')
  })

  it('findShellOrDefault falls back to an available shell when requested shell is missing', async () => {
    const available = await getAvailableShells()
    if (available.length === 0) {
      return
    }

    const missingShell = __LINUX__ ? ('Terminology' as Shell) : Default

    const found = await findShellOrDefault(missingShell)
    assert.ok(found, 'Expected fallback shell to be returned')
    assert.ok(
      available.some(s => s.shell === found.shell && s.path === found.path),
      'Expected fallback shell to be one of the available shells'
    )
  })

  it('launchShell rejects with ShellError when passed undefined', async () => {
    await assert.rejects(
      () => launchShell(undefined as any, '/tmp', () => {}),
      (err: unknown) => err instanceof ShellError
    )
  })
})
