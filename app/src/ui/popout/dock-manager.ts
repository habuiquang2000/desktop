export type DockZone = 'left' | 'right' | 'center' | 'none'

export type DockSide = 'left' | 'right'

export interface IPanelBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface IDockDragState {
  readonly active: boolean
  readonly panelId: string
  readonly title: string
  readonly dockZone: DockZone
  readonly allowedZones: ReadonlyArray<DockZone>
  readonly isTearOff: boolean
  readonly allDetached: boolean
}

const BOUNDS_STORAGE_PREFIX = 'github-desktop-popout-bounds-'
const DOCK_SIDE_STORAGE_PREFIX = 'github-desktop-popout-dock-side-'

function getLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function loadPanelBounds(panelId: string): IPanelBounds | null {
  const storage = getLocalStorage()
  if (!storage) {
    return null
  }

  try {
    const raw = storage.getItem(`${BOUNDS_STORAGE_PREFIX}${panelId}`)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<IPanelBounds>
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y) &&
      parsed.width >= 200 &&
      parsed.height >= 200
    ) {
      return clampBoundsToScreen({
        x: parsed.x,
        y: parsed.y,
        width: parsed.width,
        height: parsed.height,
      })
    }
  } catch {
    return null
  }

  return null
}

export function savePanelBounds(panelId: string, bounds: IPanelBounds): void {
  const storage = getLocalStorage()
  if (!storage) {
    return
  }

  try {
    storage.setItem(
      `${BOUNDS_STORAGE_PREFIX}${panelId}`,
      JSON.stringify({
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
      })
    )
  } catch {
    // Ignore storage quota errors
  }
}

export function clampBoundsToScreen(bounds: IPanelBounds): IPanelBounds {
  if (typeof window === 'undefined' || !window.screen) {
    return bounds
  }

  const screenAny = window.screen as Screen & {
    availLeft?: number
    availTop?: number
  }
  const availLeft = screenAny.availLeft ?? 0
  const availTop = screenAny.availTop ?? 0
  const availWidth = window.screen.availWidth || 1920
  const availHeight = window.screen.availHeight || 1080

  const width = Math.min(bounds.width, availWidth)
  const height = Math.min(bounds.height, availHeight)
  const minVisible = 100

  const x = Math.max(
    availLeft - width + minVisible,
    Math.min(bounds.x, availLeft + availWidth - minVisible)
  )
  const y = Math.max(
    availTop,
    Math.min(bounds.y, availTop + availHeight - minVisible)
  )

  return { x, y, width, height }
}

export function loadPanelDockSide(
  panelId: string,
  defaultSide: DockSide
): DockSide {
  const storage = getLocalStorage()
  if (!storage) {
    return defaultSide
  }

  try {
    const val = storage.getItem(`${DOCK_SIDE_STORAGE_PREFIX}${panelId}`)
    if (val === 'left' || val === 'right') {
      return val
    }
  } catch {
    // Ignore storage errors
  }

  return defaultSide
}

export function savePanelDockSide(panelId: string, side: DockSide): void {
  const storage = getLocalStorage()
  if (!storage) {
    return
  }

  try {
    storage.setItem(`${DOCK_SIDE_STORAGE_PREFIX}${panelId}`, side)
  } catch {
    // Ignore storage errors
  }
}

/**
 * Determines which Photoshop-style dock zone (if any) the cursor is hovering over
 * within the main GitHub Desktop window.
 */
export function detectDockZone(
  screenX: number,
  screenY: number,
  allowedZones: ReadonlyArray<DockZone>,
  allDetached: boolean = false
): DockZone {
  if (typeof window === 'undefined') {
    return 'none'
  }

  const left = window.screenLeft ?? window.screenX ?? 0
  const top = window.screenTop ?? window.screenY ?? 0
  const width = window.innerWidth || 1200
  const height = window.innerHeight || 800
  const right = left + width
  const bottom = top + height

  const edgeTolerance = 8
  const insideX =
    screenX >= left - edgeTolerance && screenX <= right + edgeTolerance
  const insideY =
    screenY >= top - edgeTolerance && screenY <= bottom + edgeTolerance

  if (!insideX || !insideY) {
    return 'none'
  }

  const sideBand = Math.min(140, Math.max(84, Math.round(width * 0.14)))

  if (allowedZones.includes('left') && screenX <= left + sideBand) {
    return 'left'
  }

  if (allowedZones.includes('right') && screenX >= right - sideBand) {
    return 'right'
  }

  if (allowedZones.includes('center')) {
    if (allDetached) {
      return 'center'
    }
    const centerTopBand = top + Math.min(116, Math.max(72, height * 0.14))
    if (screenY <= centerTopBand) {
      return 'center'
    }
  }

  return 'none'
}

type DragListener = (state: IDockDragState) => void

const IDLE_STATE: IDockDragState = {
  active: false,
  panelId: '',
  title: '',
  dockZone: 'none',
  allowedZones: [],
  isTearOff: false,
  allDetached: false,
}

/**
 * Coordinates live drag-to-undock and drag-to-dock sessions across the main
 * window and frameless floating panel windows.
 */
class DockDragCoordinator {
  private state: IDockDragState = IDLE_STATE
  private listeners = new Set<DragListener>()
  private isListeningToMainDoc = false
  private tearOffHandlers = new Map<
    string,
    {
      readonly onMove: (screenX: number, screenY: number) => void
      readonly onEnd: (screenX: number, screenY: number) => void
    }
  >()

  public getState(): IDockDragState {
    return this.state
  }

  public subscribe(listener: DragListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(next: IDockDragState) {
    this.state = next
    for (const listener of this.listeners) {
      listener(next)
    }
  }

  private attachMainDocListeners() {
    if (this.isListeningToMainDoc || typeof document === 'undefined') {
      return
    }
    this.isListeningToMainDoc = true
    document.addEventListener('mousemove', this.onMainDocMouseMove)
    document.addEventListener('mouseup', this.onMainDocMouseUp, true)
  }

  private detachMainDocListeners() {
    if (!this.isListeningToMainDoc || typeof document === 'undefined') {
      return
    }
    this.isListeningToMainDoc = false
    document.removeEventListener('mousemove', this.onMainDocMouseMove)
    document.removeEventListener('mouseup', this.onMainDocMouseUp, true)
  }

  private getMainWindowScreenCoords(event: MouseEvent): {
    readonly screenX: number
    readonly screenY: number
  } {
    const winLeft =
      typeof window !== 'undefined'
        ? window.screenLeft ?? window.screenX ?? 0
        : 0
    const winTop =
      typeof window !== 'undefined'
        ? window.screenTop ?? window.screenY ?? 0
        : 0
    if (
      typeof event.clientX === 'number' &&
      typeof event.clientY === 'number'
    ) {
      return {
        screenX: winLeft + event.clientX,
        screenY: winTop + event.clientY,
      }
    }
    return { screenX: event.screenX, screenY: event.screenY }
  }

  private onMainDocMouseMove = (event: MouseEvent) => {
    if (!this.state.active || !this.state.isTearOff) {
      return
    }
    const { screenX, screenY } = this.getMainWindowScreenCoords(event)
    this.updateDrag(screenX, screenY, true)
  }

  private onMainDocMouseUp = (event: MouseEvent) => {
    if (!this.state.active || !this.state.isTearOff) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const { screenX, screenY } = this.getMainWindowScreenCoords(event)
    this.endDrag(screenX, screenY)
  }

  public startDrag(params: {
    readonly panelId: string
    readonly title: string
    readonly allowedZones: ReadonlyArray<DockZone>
    readonly isTearOff: boolean
    readonly allDetached?: boolean
    readonly screenX: number
    readonly screenY: number
  }) {
    const allDetached = params.allDetached ?? false
    const dockZone = params.isTearOff
      ? 'none'
      : detectDockZone(
          params.screenX,
          params.screenY,
          params.allowedZones,
          allDetached
        )

    this.emit({
      active: true,
      panelId: params.panelId,
      title: params.title,
      dockZone,
      allowedZones: params.allowedZones,
      isTearOff: params.isTearOff,
      allDetached,
    })

    if (params.isTearOff) {
      this.attachMainDocListeners()
    }
  }

  public updateDrag(
    screenX: number,
    screenY: number,
    allowDockDuringTearOff: boolean = true
  ): DockZone {
    if (!this.state.active) {
      return 'none'
    }

    const dockZone =
      this.state.isTearOff && !allowDockDuringTearOff
        ? 'none'
        : detectDockZone(
            screenX,
            screenY,
            this.state.allowedZones,
            this.state.allDetached
          )

    if (dockZone !== this.state.dockZone) {
      this.emit({
        ...this.state,
        dockZone,
      })
    }

    if (this.state.isTearOff) {
      const handler = this.tearOffHandlers.get(this.state.panelId)
      handler?.onMove(screenX, screenY)
    }

    return dockZone
  }

  public endDrag(screenX: number, screenY: number): DockZone {
    if (!this.state.active) {
      return 'none'
    }

    this.detachMainDocListeners()

    const { panelId, isTearOff, allowedZones, allDetached } = this.state
    const dockZone = detectDockZone(screenX, screenY, allowedZones, allDetached)

    if (isTearOff) {
      const handler = this.tearOffHandlers.get(panelId)
      handler?.onEnd(screenX, screenY)
    }

    this.emit(IDLE_STATE)
    return dockZone
  }

  public cancelDrag() {
    this.detachMainDocListeners()
    if (!this.state.active) {
      return
    }
    this.emit(IDLE_STATE)
  }

  public registerTearOffHandler(
    panelId: string,
    handlers: {
      readonly onMove: (screenX: number, screenY: number) => void
      readonly onEnd: (screenX: number, screenY: number) => void
    }
  ): () => void {
    this.tearOffHandlers.set(panelId, handlers)
    return () => {
      if (this.tearOffHandlers.get(panelId) === handlers) {
        this.tearOffHandlers.delete(panelId)
      }
    }
  }
}

export const dockDragCoordinator = new DockDragCoordinator()
