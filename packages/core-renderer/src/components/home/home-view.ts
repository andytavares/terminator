import { create } from 'zustand'
import { recordUse } from '../../usage/record'
import { useExtensionRegistry } from '../../extensions/registry'
import { useDeskSelection } from './desk-selection'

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

/** Every "go Home": Today, with no task page open (ADR 184). */
export function showHomeToday(): void {
  useExtensionRegistry.getState().setActiveGlobalTab('core.home')
  useDeskSelection.getState().closeThread()
  useHomeView.getState().show('desk')
}
