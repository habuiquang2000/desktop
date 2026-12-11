import { render, screen, waitFor } from '../../helpers/ui/render'
import assert from 'node:assert'
import { it } from 'node:test'
import * as React from 'react'
import {
  clampBoundsToScreen,
  detectDockZone,
  dockDragCoordinator,
  loadPanelBounds,
  loadPanelDockSide,
  savePanelBounds,
  savePanelDockSide,
} from '../../../src/ui/popout/dock-manager'
import { DockZoneOverlay } from '../../../src/ui/popout/dock-zone-overlay'

it('detects left, right, center, and none dock zones', () => {
  Object.defineProperty(window, 'screenLeft', {
    value: 100,
    configurable: true,
  })
  Object.defineProperty(window, 'screenTop', { value: 50, configurable: true })
  Object.defineProperty(window, 'innerWidth', {
    value: 1000,
    configurable: true,
  })
  Object.defineProperty(window, 'innerHeight', {
    value: 800,
    configurable: true,
  })

  assert.strictEqual(
    detectDockZone(120, 300, ['left', 'right', 'center']),
    'left'
  )
  assert.strictEqual(
    detectDockZone(1080, 300, ['left', 'right', 'center']),
    'right'
  )
  assert.strictEqual(
    detectDockZone(500, 90, ['left', 'right', 'center']),
    'center'
  )
  assert.strictEqual(
    detectDockZone(500, 400, ['left', 'right', 'center']),
    'none'
  )
  assert.strictEqual(
    detectDockZone(500, 400, ['left', 'right', 'center'], true),
    'center'
  )
  assert.strictEqual(
    detectDockZone(1500, 400, ['left', 'right', 'center']),
    'none'
  )
})

it('persists and clamps panel bounds and dock side', () => {
  savePanelBounds('sidebar', { x: 120, y: 80, width: 360, height: 600 })
  const loaded = loadPanelBounds('sidebar')
  assert.ok(loaded !== null)
  assert.strictEqual(loaded.width, 360)
  assert.strictEqual(loaded.height, 600)

  const clamped = clampBoundsToScreen({
    x: 99999,
    y: -500,
    width: 360,
    height: 600,
  })
  assert.ok(clamped.x < 99999)
  assert.ok(clamped.y >= 0)

  savePanelDockSide('sidebar', 'right')
  assert.strictEqual(loadPanelDockSide('sidebar', 'left'), 'right')
})

it('renders Photoshop-style DockZoneOverlay when drag is active', async () => {
  render(<DockZoneOverlay />)
  assert.strictEqual(document.querySelector('.photoshop-dock-overlay'), null)

  Object.defineProperty(window, 'screenLeft', { value: 0, configurable: true })
  Object.defineProperty(window, 'screenTop', { value: 0, configurable: true })
  Object.defineProperty(window, 'innerWidth', {
    value: 1200,
    configurable: true,
  })
  Object.defineProperty(window, 'innerHeight', {
    value: 800,
    configurable: true,
  })

  dockDragCoordinator.startDrag({
    panelId: 'sidebar',
    title: 'Repository Sidebar',
    allowedZones: ['left', 'right', 'center'],
    isTearOff: false,
    screenX: 40,
    screenY: 300,
  })

  await waitFor(() =>
    assert.ok(document.querySelector('.photoshop-dock-overlay'))
  )
  assert.ok(screen.getByText('Dock Repository Sidebar Left'))

  dockDragCoordinator.cancelDrag()

  await waitFor(() =>
    assert.strictEqual(document.querySelector('.photoshop-dock-overlay'), null)
  )
})
