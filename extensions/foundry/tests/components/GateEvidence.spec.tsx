import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { GateEvidence } from '../../src/components/GateEvidence'

describe('GateEvidence', () => {
  describe('the failed step', gateEvidenceTheFailedStepTests)
  describe('other evidence', otherEvidenceTests)
})

function gateEvidenceTheFailedStepTests() {
  it('shows the failed step’s last lines, labelled in words', () => {
    render(
      <GateEvidence
        evidence={[
          {
            kind: 'stdout',
            exitCode: 1,
            path: '/data/orders/WO-1/runs/final-integration.1.log',
            excerpt: 'Error: Process failed to launch!',
          },
        ]}
      />
    )
    expect(screen.getByText('Last lines of the output')).toBeTruthy()
    expect(screen.getByText('Error: Process failed to launch!')).toBeTruthy()
    expect(screen.getByText(/final-integration\.1\.log/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\bstdout\b/)
  })
}

function otherEvidenceTests() {
  it('names evidence without an excerpt in words, never by its kind code', () => {
    render(
      <GateEvidence evidence={[{ kind: 'exit_code', exitCode: 2 }, { kind: 'report_file' }]} />
    )
    expect(screen.getByText('Exit code 2')).toBeTruthy()
    expect(screen.getByText('A report file')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/exit_code|report_file/)
  })

  it('renders nothing when there is no evidence', () => {
    const { container } = render(<GateEvidence evidence={[]} />)
    expect(container.textContent).toBe('')
  })
}

describe('GateEvidence, until it is asked for', () => {
  it('starts closed, so the output is a click away rather than a wall', () => {
    render(
      <GateEvidence evidence={[{ kind: 'stdout', excerpt: 'Error: Process failed to launch!' }]} />
    )
    expect((screen.getByRole('group') as HTMLDetailsElement).open).toBe(false)
  })
})

describe('GateEvidence, a diff', () => {
  it('draws a diff excerpt as rows with their signs, not as plain text', () => {
    const excerpt = '@@ -1,2 +1,2 @@\n const a = 1\n-const b = 2\n+const b = 3'
    render(<GateEvidence evidence={[{ kind: 'diff', path: 'src/a.ts', excerpt }]} />)
    const removed = within(screen.getByRole('row', { name: /const b = 2/ }))
    const added = within(screen.getByRole('row', { name: /const b = 3/ }))
    expect(removed.getByText('-')).toBeTruthy()
    expect(added.getByText('+')).toBeTruthy()
  })
})
