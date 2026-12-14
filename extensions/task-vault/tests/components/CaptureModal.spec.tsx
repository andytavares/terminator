import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge } from './helpers/bridge'

vi.mock('../../src/components/SmartTaskInput', () => import('./helpers/input-stubs'))

import { CaptureModal } from '../../src/components/TaskVaultView'
import { useVaultNavStore } from '../../src/stores/vault-nav.store'

beforeEach(() => {
  installVaultBridge()
  useVaultNavStore.setState({ showCaptureModal: true })
})

afterEach(() => {
  cleanup()
})

describe('CaptureModal parsing', () => {
  it('shows what it parsed from the text as chips while typing', async () => {
    const user = userEvent.setup()
    render(<CaptureModal />)
    await user.type(
      screen.getByLabelText('Capture a thought'),
      'Call the venue @offsite +phone #events due:2026-12-18'
    )
    const chips = screen.getByRole('list', { name: 'Parsed from the text' })
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent)
    ).toEqual(['Due Friday 18 December', 'Offsite', '+Phone', 'Events', 'Goes to the inbox'])
  })

  it('shows only where the text goes before anything is tagged', () => {
    render(<CaptureModal />)
    const chips = screen.getByRole('list', { name: 'Parsed from the text' })
    expect(chips.textContent).toBe('Goes to the inbox')
    expect(screen.getByText(/Opens from anywhere with/).textContent).toBe(
      'Opens from anywhere with ⌘⇧O'
    )
  })

  it('opens near the top, like a launcher', () => {
    render(<CaptureModal />)
    expect(screen.getByRole('dialog').classList.contains('tmui-modal--top')).toBe(true)
  })
})
