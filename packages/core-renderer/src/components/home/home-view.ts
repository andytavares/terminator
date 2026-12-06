import { create } from 'zustand'
import { recordUse } from '../../usage/record'

export const HOME_VIEW_NAMES = ['desk', 'insights', 'scheduled'] as const
export type HomeViewName = (typeof HOME_VIEW_NAMES)[number]

/** Which of Home's views shows; the Today rail's "Open Insights" link switches it. */
export const useHomeView = create<{ view: HomeViewName; show: (view: HomeViewName) => void }>(
  (set, get) => ({
    view: 'desk',
    show: (view) => {
      if (get().view !== view) recordUse(`core.home.view.${view}`)
      set({ view })
    },
  })
)
