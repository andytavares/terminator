import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HomeSkeleton } from '../../../../src/components/home/HomeSkeleton'

describe('HomeSkeleton', () => {
  it('is a busy status named Loading', () => {
    render(<HomeSkeleton />)
    const status = screen.getByRole('status', { name: 'Loading' })
    expect(status.getAttribute('aria-busy')).toBe('true')
  })
})
