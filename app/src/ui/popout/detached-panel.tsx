import * as React from 'react'
import * as ReactDOM from 'react-dom'
import classNames from 'classnames'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Button } from '../lib/button'
import {
  clampBoundsToScreen,
  detectDockZone,
  dockDragCoordinator,
  DockZone,
  loadPanelBounds,
  savePanelBounds,
} from './dock-manager'

export interface IDetachedPanelProps {
  /** Unique ID for the detached panel */
  readonly id: string

  /** User visible title for the panel */
  readonly title: string

  /** Whether the panel is currently detached into a floating panel */
  readonly isDetached: boolean

  /** Callback invoked when the panel should reattach to the main window */
  readonly onReattach: (dockZone?: DockZone) => void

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

  /** Allowed dock zones when dragging back into the main window */
  readonly allowedDockZones?: ReadonlyArray<DockZone>

  /** Whether all workspace panels are currently detached */
  readonly allDetached?: boolean
}

interface IDetachedPanelState {
  readonly floatingDocument: Document | null
  readonly isDraggingFloating: boolean
  readonly dockTargetZone: DockZone
  readonly isDocking: boolean
  readonly didJustDock: boolean
}

function getInitialDimensions(id: string): { width: number; height: number } {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1200
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800

  if (id === 'sidebar') {
    return {
      width: Math.min(380, Math.max(280, winW - 60)),
      height: Math.min(680, Math.max(380, winH - 80)),
    }
  }
  if (id === 'repositories') {
    return {
      width: Math.min(320, Math.max(250, winW - 60)),
      height: Math.min(600, Math.max(340, winH - 80)),
    }
  }
  if (id === 'diff') {
    return {
      width: Math.min(920, Math.max(520, winW - 60)),
      height: Math.min(680, Math.max(400, winH - 80)),
    }
  }
  return {
    width: Math.min(720, Math.max(380, winW - 60)),
    height: Math.min(540, Math.max(300, winH - 80)),
  }
}

function copyStylesToWindow(target: Window, title: string): void {
  const targetDocument = target.document
  const sourceDocument = document

  targetDocument.title = title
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
 * Renders a panel in a frameless Photoshop-style floating tool window
 * with live tear-off, bounds persistence, and blue dock-zone snapping.
 */
export class DetachedPanel extends React.Component<
  IDetachedPanelProps,
  IDetachedPanelState
> {
  private attachedContainerRef = React.createRef<HTMLDivElement>()
  private lastAttachedSize: {
    readonly width: number
    readonly height: number
  } | null = null
  private floatingWindow: Window | null = null
  private floatingDragStartX = 0
  private floatingDragStartY = 0
  private floatingWindowStartX = 0
  private floatingWindowStartY = 0
  private lockedDragWidth = 0
  private lockedDragHeight = 0
  private dockTimeout: number | null = null
  private dockedAnimationTimeout: number | null = null
  private unregisterTearOff: (() => void) | null = null
  private tearOffOffsetX = 180
  private tearOffOffsetY = 14

  public constructor(props: IDetachedPanelProps) {
    super(props)
    this.state = {
      floatingDocument: null,
      isDraggingFloating: false,
      dockTargetZone: 'none',
      isDocking: false,
      didJustDock: false,
    }
  }

  public componentDidMount() {
    if (this.props.isDetached) {
      this.openFloatingWindow()
    }
  }

  public getSnapshotBeforeUpdate(prevProps: IDetachedPanelProps) {
    if (!prevProps.isDetached && this.props.isDetached) {
      const rect = this.attachedContainerRef.current?.getBoundingClientRect()
      if (rect && rect.width >= 100 && rect.height >= 100) {
        this.lastAttachedSize = {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        }
      }
    }
    return null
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
      }, 220)
    }
  }

  public componentWillUnmount() {
    this.closeFloatingWindow(false)
    this.clearDockTimeout()
    this.unregisterTearOff?.()
    this.unregisterTearOff = null
    if (this.dockedAnimationTimeout !== null) {
      window.clearTimeout(this.dockedAnimationTimeout)
      this.dockedAnimationTimeout = null
    }
  }

  private getAllowedDockZones(): ReadonlyArray<DockZone> {
    return this.props.allowedDockZones ?? ['left', 'right', 'center']
  }

  private persistCurrentBounds() {
    const popup = this.floatingWindow
    if (!popup || popup.closed) {
      return
    }
    const width = popup.outerWidth || popup.innerWidth
    const height = popup.outerHeight || popup.innerHeight
    if (width >= 200 && height >= 200) {
      savePanelBounds(this.props.id, {
        x: popup.screenX,
        y: popup.screenY,
        width,
        height,
      })
    }
  }

  private openFloatingWindow() {
    if (this.floatingWindow && !this.floatingWindow.closed) {
      this.floatingWindow.focus()
      return
    }

    const savedBounds = loadPanelBounds(this.props.id)
    const defaultDims = getInitialDimensions(this.props.id)
    const attachedDims = this.lastAttachedSize
    const width = savedBounds?.width ?? attachedDims?.width ?? defaultDims.width
    const height =
      savedBounds?.height ??
      (attachedDims ? attachedDims.height + 28 : defaultDims.height)

    const screenX = window.screenLeft ?? window.screenX ?? 0
    const screenY = window.screenTop ?? window.screenY ?? 0
    const initialPosition = this.props.initialPosition

    const rawLeft = initialPosition
      ? Math.round(initialPosition.x - width / 2)
      : savedBounds
      ? savedBounds.x
      : Math.round(screenX + (window.innerWidth - width) / 2)
    const rawTop = initialPosition
      ? Math.round(initialPosition.y - 14)
      : savedBounds
      ? savedBounds.y
      : Math.round(screenY + (window.innerHeight - height) / 2)

    const clamped = clampBoundsToScreen({
      x: rawLeft,
      y: rawTop,
      width,
      height,
    })

    this.tearOffOffsetX = Math.round(clamped.width / 2)
    this.tearOffOffsetY = 14
    this.lockedDragWidth = clamped.width
    this.lockedDragHeight = clamped.height

    const popup = window.open(
      'about:blank',
      `github-desktop-panel-${this.props.id}`,
      `popup=yes,width=${clamped.width},height=${clamped.height},left=${clamped.x},top=${clamped.y}`
    )

    if (!popup) {
      return
    }

    this.floatingWindow = popup
    copyStylesToWindow(popup, this.props.title)
    popup.addEventListener('beforeunload', this.onFloatingWindowClose)
    popup.addEventListener('keydown', this.onFloatingWindowKeyDown)
    popup.addEventListener('resize', this.onFloatingWindowResize)

    const dragState = dockDragCoordinator.getState()
    const isActiveTearOff =
      dragState.active &&
      dragState.isTearOff &&
      dragState.panelId === this.props.id

    if (isActiveTearOff) {
      this.attachTearOffSession(popup)
    } else {
      popup.focus()
    }

    this.setState({ floatingDocument: popup.document })
  }

  private moveFloatingWindowPreservingSize(x: number, y: number) {
    const popup = this.floatingWindow
    if (!popup || popup.closed) {
      return
    }
    popup.moveTo(x, y)
    if (
      this.lockedDragWidth >= 200 &&
      this.lockedDragHeight >= 200 &&
      typeof popup.resizeTo === 'function' &&
      (popup.outerWidth !== this.lockedDragWidth ||
        popup.outerHeight !== this.lockedDragHeight)
    ) {
      popup.resizeTo(this.lockedDragWidth, this.lockedDragHeight)
    }
  }

  private attachTearOffSession(popup: Window) {
    this.unregisterTearOff?.()
    this.unregisterTearOff = dockDragCoordinator.registerTearOffHandler(
      this.props.id,
      {
        onMove: (screenX: number, screenY: number) => {
          if (!this.floatingWindow || this.floatingWindow.closed) {
            return
          }
          this.moveFloatingWindowPreservingSize(
            Math.round(screenX - this.tearOffOffsetX),
            Math.round(screenY - this.tearOffOffsetY)
          )
          const zone = dockDragCoordinator.getState().dockZone
          if (zone !== this.state.dockTargetZone) {
            this.setState({ dockTargetZone: zone })
          }
        },
        onEnd: (screenX: number, screenY: number) => {
          this.detachTearOffPopupListeners()
          const zone = detectDockZone(
            screenX,
            screenY,
            this.getAllowedDockZones(),
            this.props.allDetached ?? false
          )
          this.setState({
            isDraggingFloating: false,
            dockTargetZone: 'none',
          })
          if (zone !== 'none') {
            this.dockBack(zone)
          } else {
            this.persistCurrentBounds()
            this.floatingWindow?.focus()
          }
        },
      }
    )

    popup.document.addEventListener('mousemove', this.onTearOffPopupMouseMove)
    popup.document.addEventListener('mouseup', this.onTearOffPopupMouseUp, true)
    this.setState({ isDraggingFloating: true })
  }

  private detachTearOffPopupListeners() {
    this.unregisterTearOff?.()
    this.unregisterTearOff = null
    if (this.floatingWindow && !this.floatingWindow.closed) {
      this.floatingWindow.document.removeEventListener(
        'mousemove',
        this.onTearOffPopupMouseMove
      )
      this.floatingWindow.document.removeEventListener(
        'mouseup',
        this.onTearOffPopupMouseUp,
        true
      )
    }
  }

  private onTearOffPopupMouseMove = (event: MouseEvent) => {
    dockDragCoordinator.updateDrag(event.screenX, event.screenY, true)
  }

  private onTearOffPopupMouseUp = (event: MouseEvent) => {
    dockDragCoordinator.endDrag(event.screenX, event.screenY)
  }

  private onFloatingWindowResize = () => {
    if (!this.state.isDraggingFloating) {
      this.persistCurrentBounds()
    }
  }

  private closeFloatingWindow(updateState = true) {
    this.detachTearOffPopupListeners()
    const popup = this.floatingWindow
    this.floatingWindow = null

    if (popup && !popup.closed) {
      this.persistBoundsFromPopup(popup)
      popup.removeEventListener('beforeunload', this.onFloatingWindowClose)
      popup.removeEventListener('keydown', this.onFloatingWindowKeyDown)
      popup.removeEventListener('resize', this.onFloatingWindowResize)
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
        this.state.dockTargetZone !== 'none' ||
        this.state.isDocking)
    ) {
      this.setState({
        floatingDocument: null,
        isDraggingFloating: false,
        dockTargetZone: 'none',
        isDocking: false,
      })
    }
  }

  private persistBoundsFromPopup(popup: Window) {
    const width = popup.outerWidth || popup.innerWidth
    const height = popup.outerHeight || popup.innerHeight
    if (width >= 200 && height >= 200) {
      savePanelBounds(this.props.id, {
        x: popup.screenX,
        y: popup.screenY,
        width,
        height,
      })
    }
  }

  private onFloatingWindowClose = () => {
    if (this.floatingWindow) {
      this.persistBoundsFromPopup(this.floatingWindow)
    }
    this.detachTearOffPopupListeners()
    this.floatingWindow = null
    this.clearDockTimeout()
    dockDragCoordinator.cancelDrag()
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

  private onDockBackClick = () => {
    this.dockBack()
  }

  private dockBack = (dockZone?: DockZone) => {
    if (!this.props.isDetached || this.dockTimeout !== null) {
      return
    }

    this.persistCurrentBounds()
    this.setState({
      isDraggingFloating: false,
      dockTargetZone: 'none',
      isDocking: true,
    })
    this.dockTimeout = window.setTimeout(() => {
      this.dockTimeout = null
      this.props.onReattach(dockZone)
    }, 140)
  }

  private onFloatingHeaderDoubleClick = (
    event: React.MouseEvent<HTMLElement>
  ) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, [role="button"]')) {
      return
    }
    this.dockBack()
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
    this.lockedDragWidth = popup.outerWidth || popup.innerWidth
    this.lockedDragHeight = popup.outerHeight || popup.innerHeight

    dockDragCoordinator.startDrag({
      panelId: this.props.id,
      title: this.props.title,
      allowedZones: this.getAllowedDockZones(),
      isTearOff: false,
      allDetached: this.props.allDetached ?? false,
      screenX: event.screenX,
      screenY: event.screenY,
    })

    popup.document.addEventListener('mousemove', this.onFloatingWindowMouseMove)
    popup.document.addEventListener(
      'mouseup',
      this.onFloatingWindowMouseUp,
      true
    )
    this.setState({
      isDraggingFloating: true,
      dockTargetZone: dockDragCoordinator.getState().dockZone,
    })
  }

  private onFloatingWindowMouseMove = (event: MouseEvent) => {
    const popup = this.floatingWindow
    if (!popup || popup.closed) {
      return
    }

    const deltaX = event.screenX - this.floatingDragStartX
    const deltaY = event.screenY - this.floatingDragStartY
    this.moveFloatingWindowPreservingSize(
      this.floatingWindowStartX + deltaX,
      this.floatingWindowStartY + deltaY
    )

    const dockTargetZone = dockDragCoordinator.updateDrag(
      event.screenX,
      event.screenY,
      true
    )
    if (dockTargetZone !== this.state.dockTargetZone) {
      this.setState({ dockTargetZone })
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

    const dockZone = dockDragCoordinator.endDrag(event.screenX, event.screenY)
    this.setState({ isDraggingFloating: false, dockTargetZone: 'none' })
    if (dockZone !== 'none') {
      this.dockBack(dockZone)
    } else {
      this.persistCurrentBounds()
    }
  }

  private renderFloatingPanel(): JSX.Element {
    const { icon, title, children } = this.props
    const panelIcon = icon ?? octicons.screenFull
    const isDockTarget = this.state.dockTargetZone !== 'none'

    return (
      <div
        role="dialog"
        aria-label={title}
        className={classNames('floating-undocked-panel', {
          'is-dragging': this.state.isDraggingFloating,
          'is-dock-target': isDockTarget,
          'is-docking': this.state.isDocking,
        })}
      >
        <header
          role="toolbar"
          aria-label={`${title} floating panel controls`}
          className="floating-panel-header"
          onMouseDown={this.onFloatingHeaderMouseDown}
          onDoubleClick={this.onFloatingHeaderDoubleClick}
        >
          <div className="title-area">
            <Octicon symbol={octicons.grabber} className="floating-grip-icon" />
            <Octicon symbol={panelIcon} className="floating-title-icon" />
            <span className="floating-title-text">{title}</span>
          </div>

          <div className="header-actions">
            <Button
              className="dock-back-button"
              onClick={this.onDockBackClick}
              ariaLabel="Dock back into main window (Esc)"
              tooltip="Dock back into main window (Esc)"
            >
              <Octicon symbol={octicons.screenNormal} />
            </Button>
            <button
              type="button"
              className="floating-close-button button-component"
              onClick={this.onDockBackClick}
              aria-label="Close and dock back into main window"
            >
              <Octicon symbol={octicons.x} />
            </button>
          </div>
        </header>

        <div className="floating-panel-content">{children}</div>
      </div>
    )
  }

  private renderPlaceholder(): JSX.Element {
    const icon = this.props.icon ?? octicons.screenFull
    const description =
      this.props.placeholderDescription ??
      'Viewing in a separate window. Drag onto a dock zone or click below to dock back.'

    return (
      <div
        className={classNames('panel blankslate detached-panel-placeholder', {
          'is-all-detached': this.props.allDetached,
        })}
      >
        <Octicon symbol={icon} className="placeholder-icon" />
        <div className="placeholder-title">{this.props.title} is detached</div>
        <div className="placeholder-subtitle">{description}</div>
        <div className="placeholder-actions">
          <Button
            type="submit"
            className="dock-back-button"
            onClick={this.onDockBackClick}
          >
            <Octicon symbol={octicons.screenNormal} />
            <span>Dock Back into Main Window</span>
          </Button>
        </div>
      </div>
    )
  }

  public render() {
    const { isDetached, children, className } = this.props

    if (!isDetached) {
      return (
        <div
          ref={this.attachedContainerRef}
          className={classNames('attached-panel-container', className, {
            'is-docking-in': this.state.didJustDock,
          })}
        >
          {children}
        </div>
      )
    }

    return (
      <>
        <div className={classNames('detached-panel-container', className)}>
          {this.renderPlaceholder()}
        </div>

        {this.state.floatingDocument &&
          ReactDOM.createPortal(
            this.renderFloatingPanel(),
            this.state.floatingDocument.body
          )}
      </>
    )
  }
}
