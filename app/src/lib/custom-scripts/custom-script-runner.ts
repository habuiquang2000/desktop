import { spawn, ChildProcess } from 'child_process'
import * as Path from 'path'
import * as Fs from 'fs'
import which from 'which'
import { Repository } from '../../models/repository'
import { ICustomProjectScript, IScriptRunState } from './custom-script'
import { Emitter, Disposable } from 'event-kit'

const MAX_OUTPUT_LINES = 5000

/**
 * Resolves Git bin and usr/bin directories on Windows so that Git Bash / sh take precedence over
 * Windows System32\bash.exe (WSL launcher).
 */
export function getGitDirectoriesOnWindows(): ReadonlyArray<string> {
  if (process.platform !== 'win32') {
    return []
  }

  const candidateDirs = new Set<string>()

  // 1. Try resolving git executable using which
  try {
    const gitExe = which.sync('git', { nothrow: true })
    if (gitExe) {
      const gitDir = Path.dirname(gitExe)
      candidateDirs.add(gitDir)
      candidateDirs.add(Path.resolve(gitDir, '../bin'))
      candidateDirs.add(Path.resolve(gitDir, '../usr/bin'))
      candidateDirs.add(Path.resolve(gitDir, '../../bin'))
      candidateDirs.add(Path.resolve(gitDir, '../../usr/bin'))
    }
  } catch {
    // Ignore error if which fails
  }

  // 2. Also check common directories in process.env.PATH
  const currentPath = process.env.PATH || process.env.Path || ''
  for (const part of currentPath.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) {
      continue
    }
    const lower = trimmed.toLowerCase()
    if (lower.includes('git')) {
      candidateDirs.add(trimmed)
      candidateDirs.add(Path.resolve(trimmed, '../bin'))
      candidateDirs.add(Path.resolve(trimmed, '../usr/bin'))
    }
  }

  // 3. Fallback standard Git for Windows install locations
  const systemDrive = process.env.SystemDrive || 'C:'
  const standardPaths = [
    Path.join(systemDrive, 'Program Files', 'Git', 'bin'),
    Path.join(systemDrive, 'Program Files', 'Git', 'usr', 'bin'),
    Path.join(systemDrive, 'Program Files (x86)', 'Git', 'bin'),
    Path.join(systemDrive, 'Program Files (x86)', 'Git', 'usr', 'bin'),
  ]
  if (process.env.LOCALAPPDATA) {
    standardPaths.push(
      Path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin'),
      Path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'usr', 'bin')
    )
  }

  for (const p of standardPaths) {
    candidateDirs.add(p)
  }

  // Filter only directories that actually exist on disk
  const existingDirs: string[] = []
  for (const dir of candidateDirs) {
    try {
      if (Fs.existsSync(dir)) {
        existingDirs.push(dir)
      }
    } catch {
      // Ignore filesystem permission errors
    }
  }

  return existingDirs
}

export function getScriptExecutionEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FORCE_COLOR: '1',
  }

  if (process.platform === 'win32') {
    const gitDirs = getGitDirectoriesOnWindows()
    if (gitDirs.length > 0) {
      const currentPath = env.PATH || env.Path || ''
      const updatedPath = [...gitDirs, currentPath].filter(Boolean).join(';')
      env.PATH = updatedPath
      env.Path = updatedPath
    }
  }

  return env
}

/**
 * End a script process and everything it started. On Windows `taskkill /t`
 * walks the tree; elsewhere the script runs as its own process group leader
 * (see `detached` in run()), so signalling the negative pid reaches the group.
 */
function killProcessTree(child: ChildProcess, key: string): void {
  const pid = child.pid
  if (pid === undefined) {
    return
  }

  try {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(pid), '/t', '/f'], {
        windowsHide: true,
      })
      killer.on('error', e => {
        log.warn(`Failed to run taskkill for repository ${key}`, e)
        child.kill()
      })
      return
    }

    process.kill(-pid, 'SIGTERM')
  } catch (e) {
    log.warn(`Failed to kill process group for repository ${key}`, e)
    try {
      child.kill('SIGTERM')
    } catch (err) {
      log.warn(`Failed to kill process for repository ${key}`, err)
    }
  }
}

export interface IExternalTerminalLaunch {
  readonly file: string
  readonly args: ReadonlyArray<string>
  /** Whether to run through the system shell (kept for Windows `start`). */
  readonly shell?: boolean
}

/** Quote text for an AppleScript string literal. */
function quoteAppleScriptString(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** Quote an argument for a POSIX shell. */
function quotePosixShellArgument(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

/**
 * Linux terminal emulators in order of preference, with the arguments that
 * make each one run a program given as separate argv entries.
 */
const LinuxTerminals: ReadonlyArray<{
  readonly name: string
  readonly execArgs: ReadonlyArray<string>
}> = [
  { name: 'x-terminal-emulator', execArgs: ['-e'] },
  { name: 'gnome-terminal', execArgs: ['--'] },
  { name: 'konsole', execArgs: ['-e'] },
  { name: 'xfce4-terminal', execArgs: ['-x'] },
  { name: 'kitty', execArgs: [] },
  { name: 'alacritty', execArgs: ['-e'] },
  { name: 'wezterm', execArgs: ['start', '--'] },
  { name: 'xterm', execArgs: ['-e'] },
]

/**
 * Work out how to open the user's terminal running `command` in
 * `workingDirectory`. Returns null when no terminal can be found.
 *
 * The command is user-defined shell text and is run as such; the working
 * directory is always quoted, so a path cannot inject commands.
 */
export function getExternalTerminalLaunch(
  command: string,
  workingDirectory: string,
  platform: NodeJS.Platform,
  findExecutable: (name: string) => string | null = name =>
    which.sync(name, { nothrow: true })
): IExternalTerminalLaunch | null {
  if (platform === 'win32') {
    // `start` opens a new console window running the command.
    return {
      file: 'cmd.exe',
      args: ['/c', 'start', 'cmd.exe', '/k', command],
      shell: true,
    }
  }

  const shellScript = `cd ${quotePosixShellArgument(
    workingDirectory
  )} && ${command}`

  if (platform === 'darwin') {
    return {
      file: 'osascript',
      args: [
        '-e',
        `tell application "Terminal" to do script ${quoteAppleScriptString(
          shellScript
        )}`,
        '-e',
        'tell application "Terminal" to activate',
      ],
    }
  }

  const program = ['bash', '-c', `${shellScript}; exec bash`]

  const preferred = process.env.TERMINAL
  if (preferred && findExecutable(preferred) !== null) {
    const known = LinuxTerminals.find(t => t.name === Path.basename(preferred))
    return {
      file: preferred,
      args: [...(known?.execArgs ?? ['-e']), ...program],
    }
  }

  for (const terminal of LinuxTerminals) {
    const file = findExecutable(terminal.name)
    if (file !== null) {
      return { file, args: [...terminal.execArgs, ...program] }
    }
  }

  return null
}

export class CustomScriptRunner {
  private static instance: CustomScriptRunner | null = null

  public static getInstance(): CustomScriptRunner {
    if (!CustomScriptRunner.instance) {
      CustomScriptRunner.instance = new CustomScriptRunner()
    }
    return CustomScriptRunner.instance
  }

  private processes = new Map<string, ChildProcess>()
  private executionStates = new Map<string, IScriptRunState>()
  private emitter = new Emitter()

  private getRepoKey(repository: Repository | string): string {
    return typeof repository === 'string' ? repository : repository.path
  }

  public getExecution(repository: Repository | string): IScriptRunState | null {
    const key = this.getRepoKey(repository)
    return this.executionStates.get(key) || null
  }

  public isRunning(repository: Repository | string): boolean {
    const key = this.getRepoKey(repository)
    return this.processes.has(key)
  }

  public onExecutionChanged(
    callback: (repoKey: string, state: IScriptRunState | null) => void
  ): Disposable {
    return this.emitter.on('execution-changed', ({ repoKey, state }) => {
      callback(repoKey, state)
    })
  }

  public clearOutput(repository: Repository | string): void {
    const key = this.getRepoKey(repository)
    const current = this.executionStates.get(key)
    if (current && current.status !== 'running') {
      this.executionStates.delete(key)
      this.emitter.emit('execution-changed', { repoKey: key, state: null })
    }
  }

  public async run(
    repository: Repository,
    script: ICustomProjectScript
  ): Promise<void> {
    const key = this.getRepoKey(repository)

    // If already running for this repo, do nothing
    if (this.processes.has(key)) {
      log.warn(`A script is already running for repository: ${key}`)
      return
    }

    const startTime = Date.now()
    const workingDirectory = script.workingDirectory || repository.path

    if (script.runInTerminal) {
      this.runInExternalTerminal(repository, script, workingDirectory)
      return
    }

    const isWindows = process.platform === 'win32'
    let commandToRun = script.command
    const env = getScriptExecutionEnvironment()

    if (isWindows) {
      const gitDirs = getGitDirectoriesOnWindows()
      const bashPattern = /^bash(?:\.exe)?\s+/i
      if (bashPattern.test(commandToRun)) {
        const hasBash = gitDirs.some(d =>
          Fs.existsSync(Path.join(d, 'bash.exe'))
        )
        const hasSh = gitDirs.some(d => Fs.existsSync(Path.join(d, 'sh.exe')))
        if (!hasBash && hasSh) {
          commandToRun = commandToRun.replace(bashPattern, 'sh ')
        }
      }
    }

    const shellExec = isWindows
      ? process.env.ComSpec || 'cmd.exe'
      : process.env.SHELL || '/bin/sh'
    const shellArgs = isWindows
      ? ['/d', '/s', '/c', commandToRun]
      : ['-c', commandToRun]

    const initialOutput: string[] = [
      `[antigravity] Running: ${commandToRun}`,
      `[antigravity] Working Directory: ${workingDirectory}`,
      `------------------------------------------------------------`,
    ]

    const state: IScriptRunState = {
      script,
      status: 'running',
      exitCode: null,
      startTime,
      endTime: null,
      output: initialOutput,
    }

    this.executionStates.set(key, state)
    this.emitter.emit('execution-changed', { repoKey: key, state })

    let child: ChildProcess
    try {
      if (isWindows) {
        child = spawn(shellExec, ['/d', '/s', '/c', `"${commandToRun}"`], {
          cwd: workingDirectory,
          env,
          windowsVerbatimArguments: true,
          windowsHide: true,
        })
      } else {
        // Run in its own process group so stop() can end the whole tree
        // (e.g. `npm run dev` and the server it starts), not only the shell.
        child = spawn(shellExec, shellArgs, {
          cwd: workingDirectory,
          env,
          windowsHide: true,
          detached: true,
        })
      }
    } catch (err) {
      const errorMsg = `[antigravity] Failed to spawn process: ${
        err instanceof Error ? err.message : String(err)
      }`
      const failedState: IScriptRunState = {
        script,
        status: 'failed',
        exitCode: -1,
        startTime,
        endTime: Date.now(),
        output: [...initialOutput, errorMsg],
      }
      this.executionStates.set(key, failedState)
      this.emitter.emit('execution-changed', {
        repoKey: key,
        state: failedState,
      })
      return
    }

    this.processes.set(key, child)

    let lastLineComplete = true

    const appendOutput = (text: string, forceNewLine = false) => {
      const current = this.executionStates.get(key)
      if (!current || text.length === 0) {
        return
      }

      const normalized = text.replace(/\r\n/g, '\n')
      const endsWithNewline = normalized.endsWith('\n')
      const parts = normalized.split('\n')
      if (endsWithNewline) {
        parts.pop()
      }

      let updatedOutput: string[]
      if (
        !forceNewLine &&
        !lastLineComplete &&
        current.output.length > 0 &&
        parts.length > 0
      ) {
        updatedOutput = [...current.output]
        updatedOutput[updatedOutput.length - 1] += parts[0]
        if (parts.length > 1) {
          updatedOutput.push(...parts.slice(1))
        }
      } else {
        updatedOutput = [...current.output, ...parts]
      }

      lastLineComplete = forceNewLine ? true : endsWithNewline

      if (updatedOutput.length > MAX_OUTPUT_LINES) {
        updatedOutput = updatedOutput.slice(
          updatedOutput.length - MAX_OUTPUT_LINES
        )
      }

      const updatedState: IScriptRunState = {
        ...current,
        output: updatedOutput,
      }
      this.executionStates.set(key, updatedState)
      this.emitter.emit('execution-changed', {
        repoKey: key,
        state: updatedState,
      })
    }

    child.stdout?.on('data', data => {
      appendOutput(data.toString())
    })

    child.stderr?.on('data', data => {
      appendOutput(data.toString())
    })

    child.on('error', err => {
      appendOutput(`[antigravity] Process error: ${err.message}`, true)
    })

    child.on('close', (code, signal) => {
      // stop() detaches the process from this repository straight away, and a
      // new run may have started since. Only the current run may update the
      // state, otherwise a late 'close' would overwrite the newer run.
      if (this.processes.get(key) !== child) {
        return
      }

      this.processes.delete(key)
      const current = this.executionStates.get(key)
      const endTime = Date.now()
      const elapsedSeconds = ((endTime - startTime) / 1000).toFixed(2)
      const outcome =
        code === null
          ? `was terminated by signal ${signal ?? 'unknown'}`
          : `finished with exit code ${code}`

      const finalOutput = [
        ...(current?.output || []),
        `------------------------------------------------------------`,
        `[antigravity] Process ${outcome} in ${elapsedSeconds}s`,
      ]

      const finalState: IScriptRunState = {
        script,
        status: code === 0 ? 'success' : 'failed',
        exitCode: code,
        startTime,
        endTime,
        output: finalOutput,
      }

      this.executionStates.set(key, finalState)
      this.emitter.emit('execution-changed', {
        repoKey: key,
        state: finalState,
      })
    })
  }

  public stop(repository: Repository | string): void {
    const key = this.getRepoKey(repository)
    const child = this.processes.get(key)
    if (!child) {
      return
    }

    killProcessTree(child, key)

    this.processes.delete(key)
    const current = this.executionStates.get(key)
    if (current && current.status === 'running') {
      const stoppedState: IScriptRunState = {
        ...current,
        status: 'failed',
        exitCode: -1,
        endTime: Date.now(),
        output: [...current.output, `[antigravity] Process stopped by user`],
      }
      this.executionStates.set(key, stoppedState)
      this.emitter.emit('execution-changed', {
        repoKey: key,
        state: stoppedState,
      })
    }
  }

  private runInExternalTerminal(
    repository: Repository,
    script: ICustomProjectScript,
    workingDirectory: string
  ): void {
    const key = this.getRepoKey(repository)
    const env = getScriptExecutionEnvironment()
    const startTime = Date.now()

    const setFailed = (message: string) => {
      const errorState: IScriptRunState = {
        script,
        status: 'failed',
        exitCode: -1,
        startTime,
        endTime: Date.now(),
        output: [
          `[antigravity] Failed to launch external terminal: ${message}`,
        ],
      }
      this.executionStates.set(key, errorState)
      this.emitter.emit('execution-changed', {
        repoKey: key,
        state: errorState,
      })
    }

    const launch = getExternalTerminalLaunch(
      script.command,
      workingDirectory,
      process.platform
    )
    if (launch === null) {
      setFailed(
        'No supported terminal emulator was found. Set the TERMINAL environment variable to your terminal.'
      )
      return
    }

    let child: ChildProcess
    try {
      child = spawn(launch.file, launch.args, {
        cwd: workingDirectory,
        env,
        detached: true,
        stdio: 'ignore',
        shell: launch.shell,
      })
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err))
      return
    }

    // Spawn failures such as ENOENT arrive asynchronously; without a listener
    // the 'error' event would throw.
    child.on('error', err => setFailed(err.message))
    child.unref()

    const terminalState: IScriptRunState = {
      script,
      status: 'success',
      exitCode: 0,
      startTime,
      endTime: Date.now(),
      output: [
        `[antigravity] Launched script in external terminal: ${script.command}`,
        `[antigravity] Working Directory: ${workingDirectory}`,
      ],
    }
    this.executionStates.set(key, terminalState)
    this.emitter.emit('execution-changed', {
      repoKey: key,
      state: terminalState,
    })
  }
}
