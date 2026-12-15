import assert from 'node:assert'
import { describe, it, beforeEach } from 'node:test'
import * as Path from 'path'
import * as Os from 'os'
import * as Fs from 'fs/promises'
import { Repository } from '../../src/models/repository'
import {
  ICustomProjectScript,
  getCustomScripts,
  saveCustomScript,
  deleteCustomScript,
  getHotScriptId,
  setHotScriptId,
  discoverProjectScripts,
  CustomScriptRunner,
  parseAnsiLine,
  stripAnsi,
  IScriptRunState,
  quoteShellArgument,
  buildCommandForScriptFile,
  buildNpmRunCommand,
  getExternalTerminalLaunch,
} from '../../src/lib/custom-scripts'

const isPosix = process.platform !== 'win32'

function waitForFinish(
  runner: CustomScriptRunner,
  repoPath: string,
  predicate: (state: IScriptRunState) => boolean,
  timeoutMs = 8000
): Promise<IScriptRunState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      disposable.dispose()
      reject(new Error('Timed out waiting for script state'))
    }, timeoutMs)
    const disposable = runner.onExecutionChanged((repoKey, state) => {
      if (repoKey === repoPath && state !== null && predicate(state)) {
        clearTimeout(timer)
        disposable.dispose()
        resolve(state)
      }
    })
  })
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('Custom script command quoting', () => {
  it('single-quotes POSIX arguments so nothing expands', () => {
    assert.equal(quoteShellArgument('./a b.sh', 'linux'), `'./a b.sh'`)
    assert.equal(
      quoteShellArgument(`./it's $(x).sh`, 'linux'),
      `'./it'\\''s $(x).sh'`
    )
  })

  it('refuses Windows arguments cmd.exe would expand', () => {
    assert.equal(quoteShellArgument('.\\a b.bat', 'win32'), '".\\a b.bat"')
    assert.equal(quoteShellArgument('.\\%PATH%.bat', 'win32'), null)
    assert.equal(quoteShellArgument('.\\a!b.bat', 'win32'), null)
    assert.equal(quoteShellArgument('.\\a"b.bat', 'win32'), null)
  })

  it('builds quoted commands for script files', () => {
    assert.equal(
      buildCommandForScriptFile('scripts/x$(id).sh', '.sh', 'linux'),
      `bash './scripts/x$(id).sh'`
    )
    assert.equal(
      buildCommandForScriptFile('scripts/run.ps1', '.ps1', 'win32'),
      'powershell -ExecutionPolicy Bypass -File ".\\scripts\\run.ps1"'
    )
    assert.equal(
      buildCommandForScriptFile('scripts/%TEMP%.bat', '.bat', 'win32'),
      null
    )
  })

  it('leaves plain npm script names readable and quotes the rest', () => {
    assert.equal(
      buildNpmRunCommand('build:prod', 'linux'),
      'npm run build:prod'
    )
    assert.equal(
      buildNpmRunCommand('x; rm -rf ~', 'linux'),
      `npm run 'x; rm -rf ~'`
    )
    assert.equal(buildNpmRunCommand('a%PATH%', 'win32'), null)
  })

  it('does not run command substitutions hidden in discovered file names', async () => {
    if (!isPosix) {
      return
    }

    const tempDir = await Fs.mkdtemp(Path.join(Os.tmpdir(), 'gh-inject-'))
    try {
      const marker = Path.join(tempDir, 'PWNED')
      await Fs.mkdir(Path.join(tempDir, 'scripts'))
      const evilName = 'a$(touch PWNED).sh'
      await Fs.writeFile(
        Path.join(tempDir, 'scripts', evilName),
        'echo SAFE_RUN_OK\n'
      )

      const scripts = await discoverProjectScripts(tempDir)
      const evil = scripts.find(s => s.name === evilName)
      assert.ok(evil, 'script should be discovered')

      const repo = new Repository(tempDir, 9998, null, false)
      const runner = CustomScriptRunner.getInstance()
      const done = waitForFinish(runner, tempDir, s => s.status !== 'running')
      await runner.run(repo, evil)
      const state = await done

      assert.equal(state.status, 'success', state.output.join('\n'))
      assert.ok(state.output.some(l => l.includes('SAFE_RUN_OK')))
      await assert.rejects(Fs.access(marker), 'substitution must not run')
    } finally {
      await Fs.rm(tempDir, { recursive: true, force: true })
    }
  })
})

describe('Custom script runner stop handling', () => {
  it('a stopped run cannot overwrite the run that replaced it', async () => {
    if (!isPosix) {
      return
    }

    const tempDir = await Fs.mkdtemp(Path.join(Os.tmpdir(), 'gh-stop-race-'))
    const repo = new Repository(tempDir, 9997, null, false)
    const runner = CustomScriptRunner.getInstance()

    try {
      await runner.run(repo, {
        id: 'slow',
        name: 'slow',
        command: 'sleep 5',
        source: 'custom',
      })
      assert.ok(runner.isRunning(repo))

      runner.stop(repo)
      assert.equal(runner.isRunning(repo), false)
      assert.equal(runner.getExecution(repo)?.status, 'failed')

      const done = waitForFinish(runner, tempDir, s => s.status !== 'running')
      await runner.run(repo, {
        id: 'fast',
        name: 'fast',
        command: 'sleep 0.5; echo SECOND_RUN_OK',
        source: 'custom',
      })
      const state = await done

      // Give the first process's late 'close' event time to arrive.
      await new Promise(r => setTimeout(r, 300))
      const final = runner.getExecution(repo)
      assert.equal(state.script.id, 'fast')
      assert.equal(final?.script.id, 'fast')
      assert.equal(final?.status, 'success')
      assert.ok(final?.output.some(l => l.includes('SECOND_RUN_OK')))
    } finally {
      runner.stop(repo)
      runner.clearOutput(repo)
      await Fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('stop ends processes the script started, not only the shell', async () => {
    if (!isPosix) {
      return
    }

    const tempDir = await Fs.mkdtemp(Path.join(Os.tmpdir(), 'gh-stop-tree-'))
    const repo = new Repository(tempDir, 9996, null, false)
    const runner = CustomScriptRunner.getInstance()
    const pidFile = Path.join(tempDir, 'child.pid')

    try {
      await runner.run(repo, {
        id: 'tree',
        name: 'tree',
        command: 'sleep 30 & echo $! > child.pid; wait',
        source: 'custom',
      })

      let childPid = NaN
      for (let i = 0; i < 50 && Number.isNaN(childPid); i++) {
        await new Promise(r => setTimeout(r, 100))
        try {
          childPid = parseInt(await Fs.readFile(pidFile, 'utf8'), 10)
        } catch {
          // not written yet
        }
      }
      assert.ok(isProcessAlive(childPid), 'grandchild should be running')

      runner.stop(repo)

      let alive = true
      for (let i = 0; i < 30 && alive; i++) {
        await new Promise(r => setTimeout(r, 100))
        alive = isProcessAlive(childPid)
      }
      assert.equal(alive, false, 'grandchild should be stopped')
    } finally {
      runner.clearOutput(repo)
      await Fs.rm(tempDir, { recursive: true, force: true })
    }
  })
})

describe('External terminal launch', () => {
  it('quotes the working directory and command for macOS Terminal', () => {
    const launch = getExternalTerminalLaunch(
      'echo "hi"',
      `/tmp/it's "here"`,
      'darwin'
    )
    assert.ok(launch)
    assert.equal(launch.file, 'osascript')
    assert.equal(
      launch.args[1],
      `tell application "Terminal" to do script "cd '/tmp/it'\\\\''s \\"here\\"' && echo \\"hi\\""`
    )
  })

  it('falls back through Linux terminals and passes argv, not a string', () => {
    const originalTerminal = process.env.TERMINAL
    delete process.env.TERMINAL
    try {
      const launch = getExternalTerminalLaunch(
        'npm test',
        `/home/u/my repo`,
        'linux',
        name => (name === 'gnome-terminal' ? '/usr/bin/gnome-terminal' : null)
      )
      assert.deepEqual(launch, {
        file: '/usr/bin/gnome-terminal',
        args: [
          '--',
          'bash',
          '-c',
          `cd '/home/u/my repo' && npm test; exec bash`,
        ],
      })

      assert.equal(
        getExternalTerminalLaunch('npm test', '/x', 'linux', () => null),
        null
      )
    } finally {
      if (originalTerminal !== undefined) {
        process.env.TERMINAL = originalTerminal
      }
    }
  })
})

describe('Custom Scripts model, storage and runner', () => {
  const repository = new Repository(process.cwd(), 9999, null, false)

  beforeEach(() => {
    localStorage.clear()
  })

  it('saves and retrieves custom scripts from localStorage', () => {
    assert.deepEqual(getCustomScripts(repository), [])

    const script: ICustomProjectScript = {
      id: 'custom-1',
      name: 'Build Dev',
      command: 'npm run build:dev',
      source: 'custom',
    }

    saveCustomScript(repository, script)
    const scripts = getCustomScripts(repository)
    assert.equal(scripts.length, 1)
    assert.equal(scripts[0].name, 'Build Dev')
    assert.equal(scripts[0].command, 'npm run build:dev')

    // Update existing script
    const updatedScript: ICustomProjectScript = {
      ...script,
      command: 'npm run build:prod',
    }
    saveCustomScript(repository, updatedScript)
    const updatedList = getCustomScripts(repository)
    assert.equal(updatedList.length, 1)
    assert.equal(updatedList[0].command, 'npm run build:prod')

    // Delete script
    deleteCustomScript(repository, 'custom-1')
    assert.deepEqual(getCustomScripts(repository), [])
  })

  it('manages hot script ID in localStorage', () => {
    assert.equal(getHotScriptId(repository), null)

    setHotScriptId(repository, 'custom-hot-1')
    assert.equal(getHotScriptId(repository), 'custom-hot-1')

    setHotScriptId(repository, null)
    assert.equal(getHotScriptId(repository), null)
  })

  it('auto-discovers npm scripts from package.json with strict npm usage', async () => {
    const tempDir = await Fs.mkdtemp(
      Path.join(Os.tmpdir(), 'desktop-test-scripts-')
    )
    try {
      const packageJson = {
        name: 'test-app',
        scripts: {
          test: 'mocha',
          dev: 'nodemon index.js',
          build: 'tsc',
        },
      }
      await Fs.writeFile(
        Path.join(tempDir, 'package.json'),
        JSON.stringify(packageJson)
      )

      const discovered = await discoverProjectScripts(tempDir)
      assert.equal(discovered.length, 3)

      const testScript = discovered.find(s => s.name === 'test')
      assert.ok(testScript)
      assert.equal(testScript.command, 'npm run test')
      assert.equal(testScript.source, 'package.json')

      const devScript = discovered.find(s => s.name === 'dev')
      assert.ok(devScript)
      assert.equal(devScript.command, 'npm run dev')
    } finally {
      await Fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('auto-discovers script files in scripts/ directory', async () => {
    const tempDir = await Fs.mkdtemp(
      Path.join(Os.tmpdir(), 'desktop-test-scripts-files-')
    )
    const scriptsDir = Path.join(tempDir, 'scripts')
    await Fs.mkdir(scriptsDir, { recursive: true })

    try {
      await Fs.writeFile(
        Path.join(scriptsDir, 'deploy.sh'),
        '#!/bin/bash\necho deploy'
      )
      await Fs.writeFile(Path.join(scriptsDir, 'setup.py'), 'print("setup")')

      const discovered = await discoverProjectScripts(tempDir)
      assert.ok(discovered.length >= 2)

      const shScript = discovered.find(s => s.name === 'deploy.sh')
      assert.ok(shScript)
      assert.equal(shScript.source, 'file')

      const pyScript = discovered.find(s => s.name === 'setup.py')
      assert.ok(pyScript)
      assert.equal(pyScript.source, 'file')
    } finally {
      await Fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('executes a script and captures output via CustomScriptRunner', async () => {
    const runner = CustomScriptRunner.getInstance()
    const script: ICustomProjectScript = {
      id: 'test-run-1',
      name: 'Echo Test',
      command: 'node -e "console.log(\'CUSTOM_SCRIPT_OUTPUT_OK\')"',
      source: 'custom',
    }

    let finishedState: any = null
    const disposable = runner.onExecutionChanged((_repoKey, state) => {
      if (state && (state.status === 'success' || state.status === 'failed')) {
        finishedState = state
      }
    })

    await runner.run(repository, script)

    // Wait briefly for process completion
    for (let i = 0; i < 40; i++) {
      if (finishedState) {
        break
      }
      await new Promise(r => setTimeout(r, 100))
    }

    disposable.dispose()

    assert.ok(finishedState, 'Script should have finished execution')
    if (finishedState.status !== 'success') {
      console.log('Test execution output:', finishedState.output)
    }
    assert.equal(finishedState.status, 'success')
    assert.equal(finishedState.exitCode, 0)
    assert.ok(
      finishedState.output.some((line: string) =>
        line.includes('CUSTOM_SCRIPT_OUTPUT_OK')
      ),
      'Output should contain CUSTOM_SCRIPT_OUTPUT_OK'
    )
  })

  it('prepends Git directories to PATH on Windows to avoid WSL bash conflicts', async () => {
    if (process.platform === 'win32') {
      const tempDir = await Fs.mkdtemp(
        Path.join(Os.tmpdir(), 'desktop-test-shell-')
      )
      const scriptFile = Path.join(tempDir, 'test-sh.sh')
      await Fs.writeFile(scriptFile, '#!/bin/sh\necho SHELL_EXEC_OK\n')

      const runner = CustomScriptRunner.getInstance()
      const script: ICustomProjectScript = {
        id: 'test-sh-run',
        name: 'Shell Test',
        command: `sh "${scriptFile}"`,
        source: 'file',
      }

      let finishedState: any = null
      const disposable = runner.onExecutionChanged((_repoKey, state) => {
        if (
          state &&
          (state.status === 'success' || state.status === 'failed')
        ) {
          finishedState = state
        }
      })

      try {
        await runner.run(repository, script)

        for (let i = 0; i < 40; i++) {
          if (finishedState) {
            break
          }
          await new Promise(r => setTimeout(r, 100))
        }

        disposable.dispose()

        if (finishedState?.status !== 'success') {
          console.log('Failed shell test output:', finishedState?.output)
        }

        assert.ok(finishedState, 'Script should have finished execution')
        assert.equal(finishedState.status, 'success')
        assert.equal(finishedState.exitCode, 0)
        assert.ok(
          finishedState.output.some((line: string) =>
            line.includes('SHELL_EXEC_OK')
          ),
          'Output should contain SHELL_EXEC_OK'
        )

        // Also test bash command explicitly
        let finishedBashState: any = null
        const bashDisposable = runner.onExecutionChanged((_repoKey, state) => {
          if (
            state &&
            (state.status === 'success' || state.status === 'failed')
          ) {
            finishedBashState = state
          }
        })

        const bashScript: ICustomProjectScript = {
          id: 'test-bash-run',
          name: 'Bash Test',
          command: `bash "${scriptFile}"`,
          source: 'file',
        }

        await runner.run(repository, bashScript)

        for (let i = 0; i < 40; i++) {
          if (finishedBashState) {
            break
          }
          await new Promise(r => setTimeout(r, 100))
        }

        bashDisposable.dispose()

        if (finishedBashState?.status !== 'success') {
          console.log('Failed bash test output:', finishedBashState?.output)
        }

        assert.ok(
          finishedBashState,
          'Bash script should have finished execution'
        )
        assert.equal(finishedBashState.status, 'success')
        assert.equal(finishedBashState.exitCode, 0)
        assert.ok(
          finishedBashState.output.some((line: string) =>
            line.includes('SHELL_EXEC_OK')
          ),
          'Output should contain SHELL_EXEC_OK'
        )
      } finally {
        await Fs.rm(tempDir, { recursive: true, force: true })
      }
    }
  })
})

describe('ANSI parser for script output', () => {
  it('parses standard, bright, dim, and reset SGR codes', () => {
    const raw =
      '\x1b[90m  ├─\x1b[39m \x1b[2m.output\\chrome-mv3\\\x1b[22m\x1b[34micon\\128.png\x1b[39m \x1b[2m4.78 kB\x1b[22m'
    const { segments, endStyle } = parseAnsiLine(raw)

    assert.equal(
      segments.map(s => s.text).join(''),
      '  ├─ .output\\chrome-mv3\\icon\\128.png 4.78 kB'
    )
    assert.equal(segments[0].style.fg, '#6e7681')
    assert.equal(segments[2].style.dim, true)
    assert.equal(segments[3].style.fg, '#58a6ff')
    assert.equal(segments[3].style.dim, undefined)
    assert.deepEqual(endStyle, {})
  })

  it('strips ANSI and non-SGR escape sequences cleanly', () => {
    const raw = '\x1b[36mΣ Total size:\x1b[39m 375.12 kB\x1b[2K'
    assert.equal(stripAnsi(raw), 'Σ Total size: 375.12 kB')
  })

  it('resolves carriage return overwrites on a line', () => {
    const raw = 'Building 10%\rBuilding 50%\r\x1b[32m✔ Finished\x1b[39m'
    const { segments } = parseAnsiLine(raw)
    assert.equal(segments.map(s => s.text).join(''), '✔ Finished')
    assert.equal(segments[0].style.fg, '#3fb950')
  })
})
