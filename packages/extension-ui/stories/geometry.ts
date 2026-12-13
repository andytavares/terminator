import { expect } from 'storybook/test'

/** Anything with a box on screen: an element, or a Range around a bare text label. */
type Boxed = { getBoundingClientRect(): DOMRect }

/** The child's box sits within the parent's box: nothing spills over the border. */
export async function expectInside(child: Boxed, parent: Boxed): Promise<void> {
  const inner = child.getBoundingClientRect()
  const outer = parent.getBoundingClientRect()
  await expect(inner.left).toBeGreaterThanOrEqual(outer.left - 0.5)
  await expect(inner.top).toBeGreaterThanOrEqual(outer.top - 0.5)
  await expect(inner.right).toBeLessThanOrEqual(outer.right + 0.5)
  await expect(inner.bottom).toBeLessThanOrEqual(outer.bottom + 0.5)
}

function verticalCentre(boxed: Boxed): number {
  const box = boxed.getBoundingClientRect()
  return box.top + box.height / 2
}

/** The two boxes share one centre line. */
export async function expectCentredOnSameLine(first: Boxed, second: Boxed): Promise<void> {
  await expect(Math.abs(verticalCentre(first) - verticalCentre(second))).toBeLessThanOrEqual(1)
}

/** Every box starts at the same top as the first. */
export async function expectSameTop(elements: Boxed[]): Promise<void> {
  const tops = elements.map((element) => Math.round(element.getBoundingClientRect().top))
  await expect(new Set(tops).size).toBe(1)
}
