import * as React from 'react'
import * as ReactDOM from 'react-dom'
import classNames from 'classnames'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Button } from '../lib/button'

export interface IDetachedPanelProps {
  /** Unique ID for the detached panel */
  readonly id: string

  /** User visible title for the panel */
  readonly title: string

  /** Whether the panel is currently detached into a floating panel */
  readonly isDetached: boolean

  /** Callback invoked when the panel should reattach to the main window */
  readonly onReattach: () => void

  /** The content to be rendered (either inline or in the floating window) */
  readonly children: React.ReactNode

  /** Optional icon to display in header/placeholder */
  readonly icon?: octicons.OcticonSymbolVariants

  /** Optional description for the in-app placeholder when detached */
  readonly placeholderDescription?: string

  /** Class name to apply to the container */
  readonly className?: string

  /** Initial screen coordinates (from a drag-out drop) to place the new window */
  readonly initialPosition?: { readonly x: number; readonly y: number }
}

interface IDetachedPanelState {
  readonly floatingDocument: Document | null
  readonly isDraggingFloating: boolean
  readonly isDockTarget: boolean
  readonly isDocking: boolean
  readonly didJustDock: boolean
}

function getInitialDimensions(id: string): { width: number; height: number } {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1200
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800

  if (id === 'sidebar') {
    return {
      width: Math.min(420, Math.max(320, winW - 60)),
      height: Math.min(680, Math.max(400, winH - 80)),
    }
  }
  if (id === 'diff') {
    return {
      width: Math.min(960, Math.max(540, winW - 60)),
      height: Math.min(680, Math.max(420, winH - 80)),
    }
  }
  return {
    width: Math.min(750, Math.max(400, winW - 60)),
    height: Math.min(550, Math.max(300, winH - 80)),
  }
}

function copyStylesToWindow(target: Window): void {
  const targetDocument = target.document
  const sourceDocument = document

  targetDocument.title = 'GitHub Desktop'
  for (const attribute of Array.from(
    sourceDocument.documentElement.attributes
  )) {
    targetDocument.documentElement.setAttribute(attribute.name, attribute.value)
  }
  for (const attribute of Array.from(sourceDocument.body.attributes)) {
    targetDocument.body.setAttribute(attribute.name, attribute.value)
  }
  targetDocument.body.classList.add('detached-panel-window')
  targetDocument.body.style.margin = '0'
  targetDocument.body.style.width = '100%'
  targetDocument.body.style.height = '100%'
  targetDocument.body.style.overflow = 'hidden'

  const stylesheetNodes = sourceDocument.querySelectorAll(
    'link[rel="stylesheet"], style'
  )
  for (const stylesheetNode of Array.from(stylesheetNodes)) {
    const clonedNode = stylesheetNode.cloneNode(true)
    if (clonedNode instanceof HTMLLinkElement) {
      const href = stylesheetNode.getAttribute('href')
      if (href) {
        clonedNode.href = new URL(href, sourceDocument.baseURI).href
      }
    }
    targetDocument.head.appendChild(clonedNode)
  }
}

/**
 * Renders a panel in a taskbar-free native popup owned by the main window.
 */
export class DetachedPanel extends React.Component<
  IDetachedPanelProps,
  IDetachedPanelState
> {
  private floatingWindow: Window | null = null
  private floatingDragStartX = 0
  private floatingDragStartY = 0
  private floatingWindowStartX = 0
  private floatingWindowStartY = 0
  private dockTimeout: number | null = null
  private dockedAnimationTimeout: number | null = null

  public constructor(props: IDetachedPanelProps) {
    super(props)
    this.state = {
      floatingDocument: null,
      isDraggingFloating: false,
      isDockTarget: false,
      isDocking: false,
      didJustDock: false,
    }
  }

  public componentDidMount() {
    if (this.props.isDetached) {
      this.openFloatingWindow()
    }
  }

  public componentDidUpdate(prevProps: IDetachedPanelProps) {
    if (!prevProps.isDetached && this.props.isDetached) {
      this.openFloatingWindow()
    } else if (prevProps.isDetached && !this.props.isDetached) {
      this.closeFloatingWindow()
      this.setState({ didJustDock: true })
      this.dockedAnimationTimeout = window.setTimeout(() => {
        this.dockedAnimationTimeout = null
        this.setState({ didJustDock: false })
      }, 240)
    }
  }

  public componentWillUnmount() {
    this.closeFloatingWindow(false)
    this.clearDockTimeout()
    if (this.dockedAnimationTimeout !== null) {
      window.clearTimeout(this.dockedAnimationTimeout)
      this.dockedAnimationTimeout = null
    }
  }

  private openFloatingWindow() {
    if (this.floatingWindow && !this.floatingWindow.closed) {
      this.floatingWindow.focus()
      return
    }

    const { width, height } = getInitialDimensions(this.props.id)
    const screenX = window.screenLeft ?? window.screenX ?? 0
    const screenY = window.screenTop ?? window.screenY ?? 0
    const initialPosition = this.props.initialPosition
    const left = initialPosition
      ? Math.round(initialPosition.x - width / 2)
      : Math.round(screenX + (window.innerWidth - width) / 2)
    const top = initialPosition
      ? Math.round(initialPosition.y - 24)
      : Math.round(screenY + (window.innerHeight - height) / 2)
    const popup = window.open(
      'about:blank',
      `github-desktop-panel-${this.props.id}`,
      `popup=yes,width=${width},height=${height},left=${left},top=${top}`
    )

    if (!popup) {
      return
    }

    this.floatingWindow = popup
    copyStylesToWindow(popup)
    popup.addEventListener('beforeunload', this.onFloatingWindowClose)
    popup.addEventListener('keydown', this.onFloatingWindowKeyDown)
    popup.focus()
    this.setState({ floatingDocument: popup.document })
  }

  private closeFloatingWindow(updateState = true) {
    const popup = this.floatingWindow
    this.floatingWindow = null

    if (popup && !popup.closed) {
      popup.removeEventListener('beforeunload', this.onFloatingWindowClose)
      popup.removeEventListener('keydown', this.onFloatingWindowKeyDown)
      popup.document.removeEventListener(
        'mousemove',
        this.onFloatingWindowMouseMove
      )
      popup.document.removeEventListener(
        'mouseup',
        this.onFloatingWindowMouseUp,
        true
      )
      popup.close()
    }

    if (
      updateState &&
      (this.state.floatingDocument ||
        this.state.isDraggingFloating ||
        this.state.isDockTarget ||
        this.state.isDocking)
    ) {
      this.setState({
        floatingDocument: null,
        isDraggingFloating: false,
        isDockTarget: false,
        isDocking: false,
      })
    }
  }

  private onFloatingWindowClose = () => {
    this.floatingWindow = null
    this.clearDockTimeout()
    this.props.onReattach()
  }

  private clearDockTimeout() {
    if (this.dockTimeout !== null) {
      window.clearTimeout(this.dockTimeout)
      this.dockTimeout = null
    }
  }

  private onFloatingWindowKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      this.dockBack()
    }
  }

  private dockBack = () => {
    if (!this.props.isDetached || this.dockTimeout !== null) {
      return
    }

    this.setState({
      isDraggingFloating: false,
      isDockTarget: false,
      isDocking: true,
    })
    this.dockTimeout = window.setTimeout(() => {
      this.dockTimeout = null
      this.props.onReattach()
    }, 180)
  }

  private onFloatingHeaderMouseDown = (
    event: React.MouseEvent<HTMLElement>
  ) => {
    if (event.button !== 0) {
      return
    }

    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, [role="button"]')) {
      return
    }

    const popup = this.floatingWindow
    if (!popup || popup.closed) {
      return
    }

    event.preventDefault()
    this.floatingDragStartX = event.screenX
    this.floatingDragStartY = event.screenY
    this.floatingWindowStartX = popup.screenX
    this.floatingWindowStartY = popup.screenY
    popup.document.addEventListener('mousemove', this.onFloatingWindowMouseMove)
    popup.document.addEventListener(
      'mouseup',
      this.onFloatingWindowMouseUp,
      true
    )
    this.setState({ isDraggingFloating: true, isDockTarget: false })
  }

  private onFloatingWindowMouseMove = (event: MouseEvent) => {
    const popup = this.floatingWindow
    if (!popup || popup.closed) {
      return
    }

    const deltaX = event.screenX - this.floatingDragStartX
    const deltaY = event.screenY - this.floatingDragStartY
    popup.moveTo(
      this.floatingWindowStartX + deltaX,
      this.floatingWindowStartY + deltaY
    )

    const isDockTarget = this.isPointOverDockZone(event.screenX, event.screenY)
    if (isDockTarget !== this.state.isDockTarget) {
      this.setState({ isDockTarget })
    }
  }

  private onFloatingWindowMouseUp = (event: MouseEvent) => {
    const popup = this.floatingWindow
    if (popup && !popup.closed) {
      popup.document.removeEventListener(
        'mousemove',
        this.onFloatingWindowMouseMove
      )
      popup.document.removeEventListener(
        'mouseup',
        this.onFloatingWindowMouseUp,
        true
      )
    }

    const shouldDock = this.isPointOverDockZone(event.screenX, event.screenY)
    this.setState({ isDraggingFloating: false, isDockTarget: false })
    if (shouldDock) {
      this.dockBack()
    }
  }

  private isPointOverDockZone(screenX: number, screenY: number): boolean {
    const left = window.screenLeft ?? window.screenX ?? 0
    const top = window.screenTop ?? window.screenY ?? 0
    const right = left + window.innerWidth
    const bottom = top + window.innerHeight
    const edgeSize = 56
    const insideHorizontalBounds = screenX >= left && screenX <= right
    const insideVerticalBounds = screenY >= top && screenY <= bottom

    return (
      (insideHorizontalBounds &&
        (screenY <= top + edgeSize || screenY >= bottom - edgeSize)) ||
      (insideVerticalBounds &&
        (screenX <= left + edgeSize || screenX >= right - edgeSize))
    )
  }

  private renderDockTargetOverlay(): JSX.Element {
    return (
      <div
        className={classNames('panel-dock-target-overlay', {
          'is-docking': this.state.isDocking,
        })}
        aria-hidden="true"
      >
        <div className="panel-dock-edge panel-dock-edge-top" />
        <div className="panel-dock-edge panel-dock-edge-right" />
        <div className="panel-dock-edge panel-dock-edge-bottom" />
        <div className="panel-dock-edge panel-dock-edge-left" />
        <div className="panel-dock-target-label">
          {this.state.isDocking
            ? `Docking ${this.props.title}…`
            : `Release to dock ${this.props.title}`}
        </div>
      </div>
    )
  }

  private renderFloatingPanel(): JSX.Element {
    const { icon, title, children } = this.props
    const panelIcon = icon ?? octicons.screenFull

    return (
      <div
        role="dialog"
        aria-label={title}
        className={classNames('floating-undocked-panel', {
          'is-dragging': this.state.isDraggingFloating,
          'is-dock-target': this.state.isDockTarget,
          'is-docking': this.state.isDocking,
        })}
      >
        <header
          role="toolbar"
          aria-label={`${title} floating panel controls`}
          className="floating-panel-header"
          onMouseDown={this.onFloatingHeaderMouseDown}
        >
          <div className="title-area">
            <Octicon symbol={panelIcon} className="floating-title-icon" />
            <span className="floating-title-text">{title}</span>
            <span className="floating-badge">
              {this.state.isDocking
                ? 'Docking'
                : this.state.isDockTarget
                ? 'Dock Target'
                : 'Floating'}
            </span>
          </div>

          <div className="header-actions">
            <Button
              className="dock-back-button"
              onClick={this.dockBack}
              ariaLabel="Dock back into main window (Esc)"
            >
              <Octicon symbol={octicons.unfold} />
              <span>Dock Back into Window</span>
            </Button>
            <button
              type="button"
              className="floating-close-button button-component"
              onClick={this.dockBack}
              aria-label="Dock back into main window"
            >
              <Octicon symbol={octicons.x} />
            </button>
          </div>
        </header>

        <div className="floating-panel-content">{children}</div>
        {(this.state.isDockTarget || this.state.isDocking) && (
          <div className="floating-dock-hint">
            {this.state.isDocking
              ? `Docking ${title}…`
              : 'Release to dock in main window'}
          </div>
        )}
      </div>
    )
  }

  private renderPlaceholder(): JSX.Element {
    const icon = this.props.icon ?? octicons.screenFull
    const description =
      this.props.placeholderDescription ??
      'Viewing in a separate window. Close it or use the button below to dock it back.'

    return (
      <div
        className={classNames('panel blankslate detached-panel-placeholder')}
      >
        <Octicon symbol={icon} className="placeholder-icon" />
        <div className="placeholder-title">{this.props.title} is detached</div>
        <div className="placeholder-subtitle">{description}</div>
        <div className="placeholder-actions">
          <Button
            type="submit"
            className="dock-back-button"
            onClick={this.dockBack}
          >
            <Octicon symbol={octicons.unfold} />
            <span>Dock Back into Main Window</span>
          </Button>
        </div>
      </div>
    )
  }

  public render() {
    const { isDetached, className } = this.props

    if (isDetached) {
      return (
        <div className={`detached-panel-container ${className ?? ''}`}>
          {this.renderPlaceholder()}
          {(this.state.isDraggingFloating || this.state.isDocking) &&
            ReactDOM.createPortal(
              this.renderDockTargetOverlay(),
              document.body
            )}
          {this.state.floatingDocument &&
            ReactDOM.createPortal(
              this.renderFloatingPanel(),
              this.state.floatingDocument.body
            )}
        </div>
      )
    }

    return (
      <div
        className={classNames('attached-panel-container', className, {
          'is-docking-in': this.state.didJustDock,
        })}
      >
        {this.props.children}
      </div>
    )
  }
}
