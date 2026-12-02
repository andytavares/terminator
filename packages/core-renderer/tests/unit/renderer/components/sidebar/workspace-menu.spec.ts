import { describe, it, expect, vi } from 'vitest'
import { workspaceMenuItems } from '../../../../../src/components/sidebar/workspace-menu'

const handlers = {
  onOpenInEditor: vi.fn(),
  editorName: 'Cursor',
  onEdit: vi.fn(),
  onRemove: vi.fn(),
}

const labelsOf = (items: Array<{ label: string }>) => items.map((item) => item.label)

describe('workspaceMenuItems', () => {
  it('lists Open in the editor, then Edit workspace, then Remove workspace as danger', () => {
    const { open, manage } = workspaceMenuItems(handlers, vi.fn())
    expect(labelsOf(open)).toEqual(['Open in Cursor'])
    expect(labelsOf(manage)).toEqual(['Edit workspace', 'Remove workspace'])
    expect(manage.map((item) => !!item.danger)).toEqual([false, true])
  })

  it('names the item Open in editor when no editor was detected', () => {
    const { open } = workspaceMenuItems({ ...handlers, editorName: undefined }, vi.fn())
    expect(labelsOf(open)).toEqual(['Open in editor'])
  })

  it('leaves out an item whose handler is absent', () => {
    const { open, manage } = workspaceMenuItems({ onRemove: vi.fn() }, vi.fn())
    expect([...labelsOf(open), ...labelsOf(manage)]).toEqual(['Remove workspace'])
  })

  it('closes the menu before it opens the editor', () => {
    const order: string[] = []
    const { open } = workspaceMenuItems({ onOpenInEditor: () => order.push('open') }, () =>
      order.push('close')
    )
    open[0].onSelect()
    expect(order).toEqual(['close', 'open'])
  })
})
