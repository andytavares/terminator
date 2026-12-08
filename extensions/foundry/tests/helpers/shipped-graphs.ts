/**
 * Real run graphs built from the recipes the extension ships, for specs that
 * lay out or simulate an actual run rather than a hand-built fixture.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { buildRunGraph } from '../../src/line/run-graph.js'
import type { RunGraph } from '../../src/line/run-graph.js'
import { parseRecipe } from '../../src/recipe/parse.js'
import type { Recipe } from '../../src/recipe/parse.js'
import { draftOrder } from '../../src/order/draft.js'
import type { WorkOrder } from '../../src/order/schema.js'

export const SHIPPED_RECIPES = path.join(__dirname, '..', '..', 'recipes')

function recipeFrom(file: string): Recipe {
  const text = fs.readFileSync(path.join(SHIPPED_RECIPES, file), 'utf-8')
  const parsed = parseRecipe(text, file)
  if (!parsed.ok) throw new Error(parsed.reason)
  return parsed.value
}

function unit(id: string, lane: number): WorkOrder['plan']['units'][number] {
  return {
    id,
    title: id,
    role: 'builder',
    lane,
    dependsOn: [],
    satisfies: ['AC-1'],
    touches: [],
    verify: [],
  }
}

function orderFor(recipeId: string, lanes: number[]): WorkOrder {
  const base = draftOrder({
    id: 'WO-1',
    title: 'x',
    source: { kind: 'typed', tracker: null, key: null, url: null },
    repoPaths: lanes.map((n) => `/repos/${recipeId}-${n}`),
    now: '2026-09-06T10:00:00.000Z',
  })
  return {
    ...base,
    recipe: recipeId,
    risk: { ...base.risk, triggers: ['migration'] },
    plan: {
      ...base.plan,
      units: lanes.map((lane) => unit(`U-${lane}`, lane)),
      lanes: lanes.map((ord) => ({
        ord,
        repo: `repo-${ord}`,
        branch: '',
        role: null,
        blocks: [],
        blockedBy: [],
      })),
    },
  }
}

/** The run graph of a shipped recipe file, with one builder unit on each lane. */
export function graphFor(recipeFile: string, lanes: number[]): RunGraph {
  const recipe = recipeFrom(recipeFile)
  return buildRunGraph(orderFor(recipe.id, lanes), recipe)
}
