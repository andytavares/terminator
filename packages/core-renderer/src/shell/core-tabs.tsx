import React, { Suspense, createElement, lazy, useEffect } from 'react'
import { Box, ChartLine, House, LayoutGrid, ListChecks } from 'lucide-react'
import { useExtensionRegistry } from '../extensions/registry'
import { useSettingsStore } from '../stores/settings.store'
import { useEnvironmentsStore } from '../stores/environments.store'
import { openHandoffCount, useHandoffsStore } from '../stores/handoffs.store'
import { HomeSkeleton } from '../components/home/HomeSkeleton'
import { recordUse } from '../usage/record'
import { isRunningEnvironment } from '../../../core-shared/src/schemas/environment.schema'

// Opened on demand, so it is its own chunk rather than part of the first
// script (https://react.dev/reference/react/lazy).
const OverviewScreen = lazy(() =>
  import('../components/overview/OverviewScreen').then((m) => ({ default: m.OverviewScreen }))
)
const HomeScreen = lazy(() =>
  import('../components/home/HomeScreen').then((m) => ({ default: m.HomeScreen }))
)
const UsageScreen = lazy(() =>
  import('../components/usage/UsageScreen').then((m) => ({ default: m.UsageScreen }))
)
const EnvironmentsScreen = lazy(() =>
  import('../components/environments/EnvironmentsScreen').then((m) => ({
    default: m.EnvironmentsScreen,
  }))
)
const HandoffsScreen = lazy(() =>
  import('../components/handoffs/HandoffsScreen').then((m) => ({ default: m.HandoffsScreen }))
)

/** Registers core's app-level tabs, from Home to Environments, and opens on Home. Home
 * is registered first so it sits first in the band. */
export function useCoreTabs(openQuickActions: () => void): void {
  useEffect(() => {
    return useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.home',
      label: 'Home',
      icon: createElement(House),
      component: () => (
        <Suspense fallback={<HomeSkeleton />}>
          <HomeScreen onOpenQuickActions={openQuickActions} />
        </Suspense>
      ),
      permanent: true,
    })
  }, [openQuickActions])

  // Home is where the app opens.
  useEffect(() => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
  }, [])

  useEffect(() => {
    return useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.overview',
      label: 'Wall',
      icon: createElement(LayoutGrid),
      component: OverviewScreen,
      permanent: true,
    })
  }, [])

  useUsageTab()
  useEnvironmentsTab()
  useHandoffsTab()
}

/** Usage sits in the app band unless `ui.showUsageTab` is off; a menu item and a quick action
 * open it either way. The remote window has no menu events. */
function useUsageTab(): void {
  const show = useSettingsStore((s) => s.globalSettings?.ui?.showUsageTab ?? true)

  useEffect(() => {
    const unregister = useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.usage',
      label: 'Usage',
      icon: createElement(ChartLine),
      component: () => (
        <Suspense fallback={null}>
          <UsageScreen />
        </Suspense>
      ),
    })
    const unsubscribe = window.electronAPI.extensionEvents?.onMenuOpenUsage?.(() => {
      useExtensionRegistry.getState().setActiveGlobalTab('core.usage')
      recordUse('core.open-usage', 'menu')
    })
    return () => {
      unregister()
      unsubscribe?.()
    }
  }, [])
  useEffect(() => {
    useExtensionRegistry.getState().updateGlobalTab('core.usage', { hidden: !show })
  }, [show])
}

/** Environments sits in the app band, with the count of running ones, while environments are on. */
function useEnvironmentsTab(): void {
  const enabled = useSettingsStore((s) => s.globalSettings?.environments?.enabled ?? false)
  const running = useEnvironmentsStore((s) => s.environments.filter(isRunningEnvironment).length)

  useEffect(() => {
    return useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.environments',
      label: 'Environments',
      caption: 'Envs',
      icon: createElement(Box),
      badgeLabel: 'running',
      component: () => (
        <Suspense fallback={null}>
          <EnvironmentsScreen />
        </Suspense>
      ),
    })
  }, [])
  useEffect(() => {
    useExtensionRegistry.getState().updateGlobalTab('core.environments', {
      hidden: !enabled,
      badge: running,
    })
  }, [enabled, running])
}

/** Handoffs always sits in the app band, with the count of open ones. */
function useHandoffsTab(): void {
  const open = useHandoffsStore((s) => openHandoffCount(s.handoffs))

  useEffect(() => {
    return useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.handoffs',
      label: 'Handoffs',
      icon: createElement(ListChecks),
      badgeLabel: 'open',
      component: () => (
        <Suspense fallback={null}>
          <HandoffsScreen />
        </Suspense>
      ),
    })
  }, [])
  useEffect(() => {
    useExtensionRegistry.getState().updateGlobalTab('core.handoffs', { badge: open })
  }, [open])
}
