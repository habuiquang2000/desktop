import assert from 'node:assert'
import { afterEach, beforeEach, describe, it } from 'node:test'
import * as React from 'react'

import { formatDate } from '../../../src/lib/format-date'
import { render, screen } from '../../helpers/ui/render'
import {
  advanceTimersBy,
  enableTestTimers,
  resetTestTimers,
} from '../../helpers/ui/timers'
import { RelativeTime } from '../../../src/ui/relative-time'

const now = Date.parse('2026-03-26T12:00:00.000Z')

describe('RelativeTime', () => {
  beforeEach(() => {
    enableTestTimers(['Date', 'setTimeout'], now)
  })

  afterEach(() => {
    resetTestTimers()
  })

  it('renders recent relative text without a tooltip wrapper when disabled', () => {
    const then = new Date(now - 30 * 1000)
    render(<RelativeTime date={then} tooltip={false} />)

    const label = `${formatDate(then)} (just now)`
    const text = screen.getByText(label)

    assert.equal(text.tagName, 'SPAN')
    assert.equal(text.textContent, label)
  })

  it('renders recent relative text with the default tooltip-enabled path', () => {
    const then = new Date(now - 30 * 1000)
    render(<RelativeTime date={then} />)

    const text = screen.getByText(`${formatDate(then)} (just now)`)

    assert.equal(text.textContent, `${formatDate(then)} (just now)`)
  })

  it('updates its rendered text when the date prop changes', () => {
    const view = render(
      <RelativeTime date={new Date(now - 2 * 60 * 1000)} tooltip={false} />
    )

    const then = new Date(now - 2 * 60 * 1000)
    const initialLabel = `${formatDate(then)} (2 minutes ago)`
    assert.equal(screen.getByText(initialLabel).textContent, initialLabel)

    const later = new Date(now - 2 * 60 * 60 * 1000)
    view.rerender(<RelativeTime date={later} tooltip={false} />)

    const updatedLabel = `${formatDate(later)} (2 hours ago)`
    assert.equal(screen.getByText(updatedLabel).textContent, updatedLabel)
  })

  it('refreshes once the scheduled timeout elapses', () => {
    const then = new Date(now - 44 * 1000)
    render(<RelativeTime date={then} tooltip={false} />)

    assert.equal(
      screen.getByText(`${formatDate(then)} (just now)`).textContent,
      `${formatDate(then)} (just now)`
    )

    advanceTimersBy(16 * 1000)

    const updatedLabel = `${formatDate(then)} (1 minute ago)`
    assert.equal(screen.getByText(updatedLabel).textContent, updatedLabel)
  })

  it('renders an absolute date for older timestamps when onlyRelative is false', () => {
    const then = new Date(now - 8 * 24 * 60 * 60 * 1000)

    render(<RelativeTime date={then} onlyRelative={false} tooltip={false} />)

    const absoluteDate = formatDate(then)
    const label = `${absoluteDate} (${formatDate(then, {
      date: true,
      time: false,
    })})`

    assert.equal(screen.getByText(label).textContent, label)
  })
})
