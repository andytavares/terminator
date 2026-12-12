import { describe, it, expect } from 'vitest'

import { environmentSetupPrompt } from '../../../../src/components/agent/environment-setup-prompt'

describe('environmentSetupPrompt', () => {
  it.each([
    'image',
    'build',
    'forwardPorts',
    'containerEnv',
    'workspaceFolder',
    'postCreateCommand',
    'mounts',
  ])('names %s, a field the app reads from devcontainer.json', (field) => {
    expect(environmentSetupPrompt()).toContain(`\`${field}\``)
  })

  it('warns that only volume mounts work', () => {
    expect(environmentSetupPrompt()).toMatch(/only volume mounts/i)
  })

  it('asks for nftables in the image, so egress is a firewall', () => {
    expect(environmentSetupPrompt()).toContain('nftables')
  })

  it('asks the agent to prove the file with env_up, after pointing at a worked example', () => {
    const prompt = environmentSetupPrompt()
    expect(prompt).toContain('env_up')
    expect(prompt.indexOf('.devcontainer/devcontainer.json')).toBeLessThan(prompt.indexOf('env_up'))
  })
})
