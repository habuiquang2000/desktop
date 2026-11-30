import { fireEvent, render, screen, waitFor } from '../../helpers/ui/render'
import assert from 'node:assert'
import { it } from 'node:test'
import * as React from 'react'
import { DetachedPanel } from '../../../src/ui/popout/detached-panel'

interface IFakeFloatingWindow extends EventTarget {
  readonly document: Document
  readonly closed: boolean
  readonly screenX: number
  readonly screenY: number
  focus(): void
  moveTo(x: number, y: number): void
  close(): void
}

async function withFakeFloatingWindow(
  run: (popup: IFakeFloatingWindow) => void | Promise<void>
): Promise<void> {
  const popupDocument = document.implementation.createHTMLDocument()
  let isClosed = false
  const popup = Object.assign(new window.EventTarget(), {
    document: popupDocument,
    get closed() {
      return isClosed
    },
    screenX: 0,
    screenY: 0,
    focus: () => {},
    moveTo: () => {},
    close: () => {
      isClosed = true
    },
  }) as IFakeFloatingWindow

  const originalWindowOpen = window.open
  window.open = (() => popup as unknown as Window) as typeof window.open

  try {
    await run(popup)
  } finally {
    window.open = originalWindowOpen
  }
}

it('renders children inline when isDetached is false', () => {
  render(
    <DetachedPanel
      id="test-panel"
      title="Test Panel"
      isDetached={false}
      onReattach={() => {}}
    >
      <div data-testid="inline-content">Inline Content</div>
    </DetachedPanel>
  )

  assert.ok(screen.getByTestId('inline-content'))
  assert.strictEqual(screen.queryByText('Test Panel is detached'), null)
})

it('renders detached content in the floating window and docks back', async () => {
  await withFakeFloatingWindow(async popup => {
    let reattachCalled = false

    const { unmount } = render(
      <DetachedPanel
        id="diff"
        title="Diff View"
        isDetached={true}
        onReattach={() => {
          reattachCalled = true
        }}
        initialPosition={{ x: 400, y: 300 }}
      >
        <div data-testid="floating-content">Diff Content</div>
      </DetachedPanel>
    )

    assert.ok(screen.getByText('Diff View is detached'))
    assert.ok(
      popup.document.body.querySelector('[data-testid="floating-content"]')
    )

    fireEvent.click(
      screen.getByRole('button', { name: /Dock Back into Main Window/i })
    )
    await waitFor(() => assert.strictEqual(reattachCalled, true))
    unmount()
  })
})

it('handles Escape from the floating window', async () => {
  await withFakeFloatingWindow(async popup => {
    let reattachCalled = false

    const { unmount } = render(
      <DetachedPanel
        id="sidebar"
        title="Repository Sidebar"
        isDetached={true}
        onReattach={() => {
          reattachCalled = true
        }}
      >
        <div>Sidebar Content</div>
      </DetachedPanel>
    )

    popup.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
    await waitFor(() => assert.strictEqual(reattachCalled, true))
    unmount()
  })
})

it('updates selected History content while detached and keeps it on reattach', async () => {
  await withFakeFloatingWindow(async popup => {
    const onReattach = () => {}
    const { rerender, unmount } = render(
      <DetachedPanel
        id="diff"
        title="Diff View"
        isDetached={true}
        onReattach={onReattach}
      >
        <div data-testid="selected-file">First commit file</div>
      </DetachedPanel>
    )

    assert.ok(
      popup.document.body.querySelector('[data-testid="selected-file"]')
    )
    assert.match(popup.document.body.textContent ?? '', /First commit file/)

    rerender(
      <DetachedPanel
        id="diff"
        title="Diff View"
        isDetached={true}
        onReattach={onReattach}
      >
        <div data-testid="selected-file">Changed file from another commit</div>
      </DetachedPanel>
    )

    assert.match(
      popup.document.body.textContent ?? '',
      /Changed file from another commit/
    )

    rerender(
      <DetachedPanel
        id="diff"
        title="Diff View"
        isDetached={false}
        onReattach={onReattach}
      >
        <div data-testid="selected-file">Changed file from another commit</div>
      </DetachedPanel>
    )

    assert.match(
      screen.getByTestId('selected-file').textContent ?? '',
      /Changed file from another commit/
    )
    unmount()
  })
})
