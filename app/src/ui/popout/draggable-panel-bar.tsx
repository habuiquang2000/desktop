import * as React from 'react'
import classNames from 'classnames'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { dockDragCoordinator, DockZone } from './dock-manager'

export interface IDraggablePanelBarProps {
  /** Panel identifier used to coordinate live tear-off with DetachedPanel */
  readonly panelId?: string

  /** User-facing label of the panel being dragged (e.g. "Diff", "Sidebar", "Repositories") */
  readonly label: string

  /** Called when the user drags the bar out to detach/undock */
  readonly onDragOut?: (screenX?: number, screenY?: number) => void

  /** Allowed dock zones when dragging back into the main window */
  readonly allowedDockZones?: ReadonlyArray<DockZone>

  /** Class name */
  readonly className?: string

  /** Whether dragging is disabled */
  readonly disabled?: boolean

  /** Children to render inside the bar */
  readonly children: React.ReactNode

  /** Custom title / tooltip */
  readonly tooltip?: string

  /** Optional icon to display on the drag ghost */
  readonly icon?: octicons.OcticonSymbolVariants
}

interface IDraggablePanelBarState {
  readonly isDragging: boolean
  readonly dragDistance: number
  readonly mouseX: number
  readonly mouseY: number
}

/**
 * Wraps any panel's top header bar (e.g. Diff header, Sidebar tabs, Docked Repositories bar)
 * into a Photoshop-style live tear-off surface.
 * Dragging past the tear-off threshold immediately detaches into a floating window
 * attached to the cursor, with live dock-zone guides when hovered back over the main window.
 */
export class DraggablePanelBar extends React.Component<
  IDraggablePanelBarProps,
  IDraggablePanelBarState
> {
  private startX = 0
  private startY = 0
  private lastScreenX = 0
  private lastScreenY = 0
  private isMouseDown = false
  private hasTriggeredTearOff = false
  private barElement: HTMLDivElement | null = null
  private readonly dragThreshold = 14

  public constructor(props: IDraggablePanelBarProps) {
    super(props)
    this.state = {
      isDragging: false,
      dragDistance: 0,
      mouseX: 0,
      mouseY: 0,
    }
  }

  public componentWillUnmount() {
    this.removeDragListeners()
    if (this.barElement) {
      this.barElement.removeEventListener('mousedown', this.onMouseDown)
    }
  }

  private onBarRef = (element: HTMLDivElement | null) => {
    if (this.barElement) {
      this.barElement.removeEventListener('mousedown', this.onMouseDown)
    }
    this.barElement = element
    if (this.barElement) {
      this.barElement.addEventListener('mousedown', this.onMouseDown)
    }
  }

  private onMouseDown = (event: MouseEvent) => {
    // Only primary (left) mouse button
    if (event.button !== 0 || !this.props.onDragOut || this.props.disabled) {
      return
    }

    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) {
      return
    }

    this.startX = event.clientX
    this.startY = event.clientY
    this.lastScreenX = event.screenX
    this.lastScreenY = event.screenY
    this.isMouseDown = true
    this.hasTriggeredTearOff = false

    document.addEventListener('mousemove', this.onMouseMove)
    document.addEventListener('mouseup', this.onMouseUp, true)
  }

  private onMouseMove = (event: MouseEvent) => {
    if (!this.isMouseDown) {
      return
    }

    const deltaX = event.clientX - this.startX
    const deltaY = event.clientY - this.startY
    const distance = Math.hypot(deltaX, deltaY)

    this.lastScreenX = event.screenX
    this.lastScreenY = event.screenY

    if (!this.state.isDragging && distance > 4) {
      this.setState({
        isDragging: true,
        dragDistance: distance,
        mouseX: event.clientX,
        mouseY: event.clientY,
      })
    } else if (this.state.isDragging) {
      this.setState({
        dragDistance: distance,
        mouseX: event.clientX,
        mouseY: event.clientY,
      })
    }

    if (distance >= this.dragThreshold && !this.hasTriggeredTearOff) {
      this.hasTriggeredTearOff = true
      this.removeDragListeners()
      this.isMouseDown = false
      const panelId = this.props.panelId ?? this.props.label
      this.setState({
        isDragging: false,
        dragDistance: 0,
      })
      dockDragCoordinator.startDrag({
        panelId,
        title: this.props.label,
        allowedZones: this.props.allowedDockZones ?? [
          'left',
          'right',
          'center',
        ],
        isTearOff: true,
        screenX: this.lastScreenX,
        screenY: this.lastScreenY,
      })
      this.props.onDragOut?.(this.lastScreenX, this.lastScreenY)
    }
  }

  private onMouseUp = (event: MouseEvent) => {
    this.removeDragListeners()

    const wasDragging = this.state.isDragging
    this.isMouseDown = false
    this.hasTriggeredTearOff = false

    if (wasDragging) {
      event.preventDefault()
      event.stopPropagation()
    }

    this.setState({
      isDragging: false,
      dragDistance: 0,
    })
  }

  private removeDragListeners() {
    document.removeEventListener('mousemove', this.onMouseMove)
    document.removeEventListener('mouseup', this.onMouseUp, true)
  }

  public render() {
    const { label, className, onDragOut, disabled, tooltip, icon } = this.props
    const { isDragging, dragDistance, mouseX, mouseY } = this.state
    const isDetachable = dragDistance >= this.dragThreshold
    const canDrag = Boolean(onDragOut) && !disabled

    const defaultTitle = canDrag
      ? `Click and drag bar to undock ${label}`
      : undefined

    const ghostIcon =
      icon ?? (isDetachable ? octicons.unfold : octicons.grabber)

    return (
      <div
        ref={this.onBarRef}
        role="region"
        className={classNames('draggable-panel-bar', className, {
          'is-dragging': isDragging,
          'can-drag': canDrag,
        })}
        aria-label={tooltip ?? defaultTitle}
      >
        {this.props.children}

        {isDragging && !this.hasTriggeredTearOff && (
          <div className="drag-to-detach-ghost-overlay">
            <div
              className={classNames('drag-to-detach-ghost', 'ps-tearoff-pill', {
                ready: isDetachable,
              })}
              style={{
                left: mouseX + 14,
                top: mouseY + 14,
              }}
            >
              <Octicon symbol={ghostIcon} className="ghost-icon" />
              <span className="ghost-title">
                {isDetachable
                  ? `Release to undock ${label}`
                  : `Drag to undock ${label}`}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  }
}
