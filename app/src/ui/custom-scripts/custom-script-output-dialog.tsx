import * as React from 'react'
import classNames from 'classnames'
import { Repository } from '../../models/repository'
import { Dispatcher } from '../dispatcher'
import { Dialog, DialogContent, DialogFooter } from '../dialog'
import { OkCancelButtonGroup } from '../dialog/ok-cancel-button-group'
import { Button } from '../lib/button'
import { Octicon, syncClockwise } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import {
  CustomScriptRunner,
  IAnsiStyle,
  IScriptRunState,
  parseAnsiLine,
  stripAnsi,
} from '../../lib/custom-scripts'
import { clipboard } from 'electron'
import { Disposable } from 'event-kit'

interface ICustomScriptOutputDialogProps {
  readonly repository: Repository
  readonly dispatcher: Dispatcher
  readonly onDismissed: () => void
}

interface ICustomScriptOutputDialogState {
  readonly execution: IScriptRunState | null
  readonly copySuccess: boolean
}

const SYSTEM_LINE_PREFIX = '[antigravity] '
const DIVIDER_LINE_REGEX = /^-{20,}$/

function formatDuration(startTime: number, endTime: number | null): string {
  const end = endTime ?? Date.now()
  const ms = Math.max(0, end - startTime)
  if (ms < 1000) {
    return `${ms}ms`
  }
  const seconds = ms / 1000
  if (seconds < 60) {
    return `${seconds.toFixed(2)}s`
  }
  const mins = Math.floor(seconds / 60)
  const remSeconds = (seconds % 60).toFixed(1)
  return `${mins}m ${remSeconds}s`
}

export class CustomScriptOutputDialog extends React.Component<
  ICustomScriptOutputDialogProps,
  ICustomScriptOutputDialogState
> {
  private outputContainerRef = React.createRef<HTMLDivElement>()
  private runnerDisposable: Disposable | null = null
  private copyTimer: number | null = null
  private shouldAutoScroll = true

  public constructor(props: ICustomScriptOutputDialogProps) {
    super(props)
    const runner = CustomScriptRunner.getInstance()
    this.state = {
      execution: runner.getExecution(props.repository),
      copySuccess: false,
    }
  }

  public componentDidMount() {
    const runner = CustomScriptRunner.getInstance()
    this.runnerDisposable = runner.onExecutionChanged((repoKey, execution) => {
      if (
        repoKey === this.props.repository.path ||
        repoKey === String(this.props.repository.id)
      ) {
        this.setState({ execution }, () => {
          if (this.shouldAutoScroll) {
            this.scrollToBottom()
          }
        })
      }
    })
    this.scrollToBottom()
  }

  public componentWillUnmount() {
    this.runnerDisposable?.dispose()
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer)
      this.copyTimer = null
    }
  }

  private onTerminalScroll = () => {
    const el = this.outputContainerRef.current
    if (!el) {
      return
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    this.shouldAutoScroll = distanceFromBottom < 32
  }

  private scrollToBottom() {
    if (this.outputContainerRef.current) {
      this.outputContainerRef.current.scrollTop =
        this.outputContainerRef.current.scrollHeight
    }
  }

  private onStop = () => {
    CustomScriptRunner.getInstance().stop(this.props.repository)
  }

  private onRerun = async () => {
    const { execution } = this.state
    if (!execution) {
      return
    }
    this.shouldAutoScroll = true
    await this.props.dispatcher.runCustomScript(
      this.props.repository,
      execution.script
    )
  }

  private onCopy = () => {
    const { execution } = this.state
    if (!execution || execution.output.length === 0) {
      return
    }
    const cleanText = stripAnsi(execution.output.join('\n'))
    clipboard.writeText(cleanText)
    this.setState({ copySuccess: true })
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer)
    }
    this.copyTimer = window.setTimeout(() => {
      this.copyTimer = null
      this.setState({ copySuccess: false })
    }, 2000)
  }

  private onClear = () => {
    CustomScriptRunner.getInstance().clearOutput(this.props.repository)
    this.setState({ execution: null })
  }

  private renderTerminalLines(lines: ReadonlyArray<string>) {
    let carryStyle: IAnsiStyle = {}

    return lines.map((line, lineIndex) => {
      const plain = stripAnsi(line)

      if (DIVIDER_LINE_REGEX.test(plain.trim())) {
        carryStyle = {}
        return (
          <div key={lineIndex} className="terminal-line terminal-divider-line">
            <span className="terminal-divider-rule" />
          </div>
        )
      }

      if (plain.startsWith(SYSTEM_LINE_PREFIX)) {
        carryStyle = {}
        const message = plain.slice(SYSTEM_LINE_PREFIX.length)
        return (
          <div key={lineIndex} className="terminal-line terminal-system-line">
            <span className="terminal-system-tag">antigravity</span>
            <span className="terminal-system-message">{message}</span>
          </div>
        )
      }

      const { segments, endStyle } = parseAnsiLine(line, carryStyle)
      carryStyle = endStyle

      if (segments.length === 0) {
        return (
          <div key={lineIndex} className="terminal-line terminal-empty-line">
            {'\n'}
          </div>
        )
      }

      return (
        <div key={lineIndex} className="terminal-line">
          {segments.map((seg, segIndex) => {
            const { style } = seg
            const hasInlineColor =
              style.fg !== undefined || style.bg !== undefined
            const inlineStyle: React.CSSProperties | undefined = hasInlineColor
              ? {
                  color: style.fg,
                  backgroundColor: style.bg,
                }
              : undefined

            const segClassName = classNames({
              'ansi-bold': style.bold,
              'ansi-dim': style.dim,
              'ansi-italic': style.italic,
              'ansi-underline': style.underline,
              'ansi-strikethrough': style.strikethrough,
            })

            if (!inlineStyle && !segClassName) {
              return <React.Fragment key={segIndex}>{seg.text}</React.Fragment>
            }

            return (
              <span
                key={segIndex}
                className={segClassName || undefined}
                style={inlineStyle}
              >
                {seg.text}
              </span>
            )
          })}
        </div>
      )
    })
  }

  public render() {
    const { execution, copySuccess } = this.state
    const isRunning = execution?.status === 'running'
    const scriptName = execution?.script.name ?? 'Custom Script'
    const hasOutput = execution !== null && execution.output.length > 0
    const durationText =
      execution && !isRunning && execution.endTime !== null
        ? formatDuration(execution.startTime, execution.endTime)
        : null

    return (
      <Dialog
        id="custom-script-output-dialog"
        title={`Script Output: ${scriptName}`}
        onDismissed={this.props.onDismissed}
        onSubmit={this.props.onDismissed}
      >
        <DialogContent className="custom-script-output-content">
          <div className="custom-script-output-header">
            <div className="custom-script-output-meta">
              <div className="custom-script-command">
                <span className="command-prompt" aria-hidden="true">
                  $
                </span>
                <code>
                  {execution?.script.command || 'No script executed yet'}
                </code>
              </div>
              {execution && (
                <div className="custom-script-status-badges">
                  {isRunning ? (
                    <span className="script-badge badge-running">
                      <Octicon className="spin" symbol={syncClockwise} />
                      <span>Running</span>
                    </span>
                  ) : execution.status === 'success' ? (
                    <span className="script-badge badge-success">
                      <Octicon symbol={octicons.checkCircleFill} />
                      <span>Success (Exit 0)</span>
                    </span>
                  ) : (
                    <span className="script-badge badge-failed">
                      <Octicon symbol={octicons.xCircleFill} />
                      <span>Failed (Exit {execution.exitCode ?? -1})</span>
                    </span>
                  )}
                  {durationText && (
                    <span className="script-badge badge-duration">
                      <Octicon symbol={octicons.clock} />
                      <span>{durationText}</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="custom-script-output-actions">
              {isRunning ? (
                <Button onClick={this.onStop} className="stop-button">
                  <Octicon symbol={octicons.stop} />
                  <span>Stop</span>
                </Button>
              ) : (
                execution && (
                  <Button onClick={this.onRerun} className="output-action-btn">
                    <Octicon symbol={octicons.play} />
                    <span>Rerun</span>
                  </Button>
                )
              )}
              <Button
                onClick={this.onCopy}
                disabled={!hasOutput}
                className={classNames('output-action-btn', {
                  'copy-success': copySuccess,
                })}
              >
                <Octicon
                  symbol={copySuccess ? octicons.check : octicons.copy}
                />
                <span>{copySuccess ? 'Copied' : 'Copy'}</span>
              </Button>
              <Button
                onClick={this.onClear}
                disabled={isRunning || !execution}
                className="output-action-btn"
              >
                <Octicon symbol={octicons.trash} />
                <span>Clear</span>
              </Button>
            </div>
          </div>

          <div
            ref={this.outputContainerRef}
            className="custom-script-terminal-output"
            role="log"
            aria-live="polite"
            onScroll={this.onTerminalScroll}
          >
            {hasOutput && execution ? (
              this.renderTerminalLines(execution.output)
            ) : (
              <div className="terminal-empty-state">
                <Octicon symbol={octicons.terminal} />
                <span>No output available.</span>
              </div>
            )}
          </div>
        </DialogContent>

        <DialogFooter>
          <div className="custom-script-output-footer-bar">
            <div className="custom-script-output-footer-meta">
              {execution && (
                <span>
                  {execution.output.length}{' '}
                  {execution.output.length === 1 ? 'line' : 'lines'}
                </span>
              )}
            </div>
            <OkCancelButtonGroup
              okButtonText="Close"
              cancelButtonVisible={false}
            />
          </div>
        </DialogFooter>
      </Dialog>
    )
  }
}
