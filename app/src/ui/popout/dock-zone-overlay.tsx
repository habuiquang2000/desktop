import * as React from 'react'
import * as ReactDOM from 'react-dom'
import classNames from 'classnames'
import { dockDragCoordinator, IDockDragState } from './dock-manager'

/**
 * Renders Photoshop-style glowing blue dock guides and drop-area previews
 * over the main window whenever a panel is being dragged to dock or undock.
 */
export class DockZoneOverlay extends React.Component<{}, IDockDragState> {
  private unsubscribe: (() => void) | null = null

  public constructor(props: {}) {
    super(props)
    this.state = dockDragCoordinator.getState()
  }

  public componentDidMount() {
    this.unsubscribe = dockDragCoordinator.subscribe(state => {
      this.setState(state)
    })
  }

  public componentWillUnmount() {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  public render() {
    if (!this.state.active || typeof document === 'undefined') {
      return null
    }

    const { dockZone, allowedZones, title, allDetached } = this.state
    const showLeft = allowedZones.includes('left')
    const showRight = allowedZones.includes('right')
    const showCenter = allowedZones.includes('center')

    const overlay = (
      <div
        className={classNames('photoshop-dock-overlay', {
          'has-active-zone': dockZone !== 'none',
          'all-detached': allDetached,
        })}
        aria-hidden="true"
      >
        {showLeft && (
          <div
            className={classNames('dock-zone-guide', 'dock-zone-left', {
              active: dockZone === 'left',
            })}
          >
            <div className="dock-zone-bar" />
            {dockZone === 'left' && (
              <div className="dock-zone-badge">Dock {title} Left</div>
            )}
          </div>
        )}

        {showRight && (
          <div
            className={classNames('dock-zone-guide', 'dock-zone-right', {
              active: dockZone === 'right',
            })}
          >
            <div className="dock-zone-bar" />
            {dockZone === 'right' && (
              <div className="dock-zone-badge">Dock {title} Right</div>
            )}
          </div>
        )}

        {showCenter && (
          <div
            className={classNames('dock-zone-guide', 'dock-zone-center', {
              active: dockZone === 'center',
              'full-workspace': allDetached,
            })}
          >
            <div className="dock-zone-bar" />
            {dockZone === 'center' && (
              <div className="dock-zone-badge">Dock {title}</div>
            )}
          </div>
        )}
      </div>
    )

    return ReactDOM.createPortal(overlay, document.body)
  }
}
