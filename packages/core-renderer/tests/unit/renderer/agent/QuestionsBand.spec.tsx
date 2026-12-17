import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AgentQuestionsAsk } from '../../../../../core-shared/src/types/index'

import { QuestionsBand } from '../../../../src/components/agent/QuestionsBand'

const ask: AgentQuestionsAsk = {
  sessionId: 'agent-1',
  requestId: 'req-2',
  message: 'Three choices before I write the limiter.',
  fields: [
    {
      key: 'store',
      input: 'one',
      title: 'Where should the counters live?',
      description: null,
      choices: [
        { value: 'memory', title: 'In memory', description: 'Resets on deploy' },
        { value: 'redis', title: 'Redis', description: 'Holds across replicas' },
      ],
    },
    {
      key: 'log',
      input: 'many',
      title: 'What should a blocked request log?',
      description: null,
      choices: [
        { value: 'client', title: 'Client id', description: null },
        { value: 'path', title: 'Path', description: null },
        { value: 'count', title: 'Request count', description: null },
      ],
    },
    { key: 'note', input: 'text', title: 'Other', description: null, choices: [] },
  ],
}

function mountBand(): { onAnswer: ReturnType<typeof vi.fn> } {
  const onAnswer = vi.fn()
  render(<QuestionsBand ask={ask} onAnswer={onAnswer} />)
  return { onAnswer }
}

const sendButton = (): HTMLElement => screen.getByRole('button', { name: /Send answers/ })

describe('QuestionsBand pick one', () => {
  it('sends the value of the picked radio', async () => {
    const user = userEvent.setup()
    const { onAnswer } = mountBand()
    await user.click(screen.getByRole('radio', { name: /Redis/ }))
    await user.click(sendButton())
    expect(onAnswer).toHaveBeenCalledWith({ store: 'redis' })
  })

  it('moves the pick to the next radio on ArrowDown', async () => {
    const user = userEvent.setup()
    const { onAnswer } = mountBand()
    const inMemory = screen.getByRole('radio', { name: /In memory/ })
    await user.click(inMemory)
    expect(inMemory.matches(':focus')).toBe(true)
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('radio', { name: /Redis/ })).toHaveProperty('checked', true)
    await user.click(sendButton())
    expect(onAnswer).toHaveBeenCalledWith({ store: 'redis' })
  })
})

describe('QuestionsBand pick any', () => {
  it('sends both picked checkboxes and labels the question "Pick any"', async () => {
    const user = userEvent.setup()
    const { onAnswer } = mountBand()
    expect(screen.getByText('Pick any')).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: 'Client id' }))
    await user.click(screen.getByRole('checkbox', { name: 'Path' }))
    await user.click(sendButton())
    expect(onAnswer).toHaveBeenCalledWith({ log: ['client', 'path'] })
  })
})

describe('QuestionsBand sending', () => {
  it('sends on Cmd+Enter inside the ask', async () => {
    const user = userEvent.setup()
    const { onAnswer } = mountBand()
    await user.type(screen.getByRole('textbox', { name: 'Other' }), 'Burst of 10')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(onAnswer).toHaveBeenCalledWith({ note: 'Burst of 10' })
  })

  it('counts the answered questions as they are answered', async () => {
    const user = userEvent.setup()
    mountBand()
    expect(screen.getByText('0 of 3 answered')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: /Redis/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Path' }))
    expect(screen.getByText('2 of 3 answered')).toBeTruthy()
  })

  it('sends null on Skip', async () => {
    const user = userEvent.setup()
    const { onAnswer } = mountBand()
    await user.click(screen.getByRole('radio', { name: /Redis/ }))
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onAnswer).toHaveBeenCalledWith(null)
  })
})

describe('QuestionsBand reply in your own words', () => {
  it('offers the free-text field as "Reply in your own words" when the agent gives no hint', () => {
    mountBand()
    expect(screen.getByRole('textbox', { name: 'Other' }).getAttribute('placeholder')).toBe(
      'Reply in your own words'
    )
  })

  it('moves focus to the free-text field on R', async () => {
    mountBand()
    await userEvent.click(screen.getByRole('radio', { name: /Redis/ }))
    expect(screen.getByRole('radio', { name: /Redis/ }).matches(':focus')).toBe(true)
    await userEvent.keyboard('r')
    const reply = screen.getByRole('textbox', { name: 'Other' }) as HTMLInputElement
    expect(reply.matches(':focus')).toBe(true)
    expect(reply.value).toBe('')
  })
})
