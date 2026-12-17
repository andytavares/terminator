import { test, expect, Page } from '@playwright/test'
import {
  AppHandle,
  launchApp,
  closeApp,
  createWorkspace,
  addAndSelectProject,
  openSettingsSection,
  closeSettingsPanel,
  projectGroup,
  readTerminalRows,
  animationsSettled,
} from './helpers'
import { openExtensionSettings } from './extension-settings-page'
import { expectCentredInWindow } from './modal-centre'
import { runSteps } from './run-steps'

// An operator tunes the app from Settings and sees each change take: the theme at once, a
// workspace's own theme and shell, an extension's list setting, and a prompt that survives a
// restart.

let handle: AppHandle

test.beforeEach(async () => {
  handle = await launchApp()
  // A workspace must be *active* (a branch selected) for the Workspace Settings
  // tab to appear — clicking the card header only toggles collapse.
  await createWorkspace(handle.page, 'Settings Test Workspace', handle.userDataDir)
  await addAndSelectProject(handle.page, 'Settings Test Workspace', 'Proj')
})

test.afterEach(async () => {
  await closeApp(handle)
})

const settingsPanel = (page: Page) => page.locator('.settings-panel')
const content = (page: Page) => page.locator('.settings-panel__content')

function themeAttr(page: Page): Promise<string | null> {
  return page.evaluate(() => document.documentElement.getAttribute('data-theme'))
}

async function settingsOpensAsAPageWithCategories(): Promise<void> {
  const { page } = handle
  await page.keyboard.press('ControlOrMeta+,')
  await expect(page.getByRole('region', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)
  await expect(
    page.locator('.settings-panel__nav-item').filter({ hasText: 'Appearance' })
  ).toBeVisible()
}

async function themeSwitchesAtOnce(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Appearance')
  await content(page).locator('input[value="dark"]').check()
  await expect.poll(() => themeAttr(page)).toBe('dark')
  await content(page).locator('input[value="light"]').check()
  await expect.poll(() => themeAttr(page)).toBe('light')
}

async function workspaceThemeOverridesGlobal(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Appearance')
  await content(page).locator('input[value="dark"]').check()
  await expect.poll(() => themeAttr(page)).toBe('dark')
  await openSettingsSection(page, 'This workspace')
  await content(page).locator('input[value="light"]').check()
  await expect.poll(() => themeAttr(page)).toBe('light')
}

async function scrollbackIsConfigurable(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Terminal')
  const scrollback = content(page).locator('input[type="number"]').first()
  await scrollback.fill('5000')
  await expect(scrollback).toHaveValue('5000')
}

async function listSettingIsStoredAsList(): Promise<void> {
  const { page } = handle
  const label = 'Critical paths, one glob per line'
  const foundry = await openExtensionSettings(page, 'Foundry')
  const box = foundry.getByRole('textbox', { name: label })
  await expect(box).toHaveJSProperty('tagName', 'TEXTAREA')
  await box.fill('src/auth/**\n\n  migrations/** ')
  await closeSettingsPanel(page)
  const stored = () =>
    page.evaluate(async (key) => {
      const { values } = await window.electronAPI.extension.getSettingsValues()
      return values[key]
    }, 'terminator.foundry.criticalPaths')
  await expect.poll(stored).toEqual(['src/auth/**', 'migrations/**'])
  const reopened = await openExtensionSettings(page, 'Foundry')
  await expect(reopened.getByRole('textbox', { name: label })).toHaveValue(
    'src/auth/**\nmigrations/**'
  )
}

async function escapeClosesSettings(): Promise<void> {
  const { page } = handle
  await expect(settingsPanel(page)).toBeVisible()
  // Escape reaches the panel only while focus is inside it.
  await expect(settingsPanel(page).locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(settingsPanel(page)).toHaveCount(0)
}

async function workspaceExtensionPanelsStandApart(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'This workspace')
  const panels = content(page).locator('.extension-settings-panel')
  await expect(panels.nth(1)).toBeVisible()
  const layout = await panels.evaluateAll((elements) =>
    elements.map((panel) => {
      const style = getComputedStyle(panel)
      const heading = document.createRange()
      heading.selectNodeContents(panel.firstElementChild as HTMLElement)
      const box = panel.getBoundingClientRect()
      return {
        top: box.top,
        bottom: box.bottom,
        borderTop: style.borderTopWidth,
        headingInset: heading.getBoundingClientRect().left - box.left,
      }
    })
  )
  expect(
    layout.map((panel) => panel.borderTop),
    'each panel is a closed card'
  ).not.toContain('0px')
  expect(
    Math.min(...layout.map((panel) => panel.headingInset)),
    'the heading clears the card edge'
  ).toBeGreaterThan(4)
  expect(layout[1].top - layout[0].bottom, 'the cards do not touch').toBeGreaterThan(4)
}

async function workspaceShellOpensNewTerminals(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'This workspace')
  const shell = page.getByRole('textbox', { name: 'Default shell' })
  await shell.fill('/bin/bash')
  await shell.blur()
  // The shell is saved on blur: its "Use global default" button shows once the override is in.
  await expect(
    page
      .getByRole('group', { name: 'Default shell' })
      .getByRole('button', { name: 'Use global default' })
  ).toBeVisible()
  await closeSettingsPanel(page)
  const sessionTabs = page.locator('.tab-bar__tab--session')
  // Proj opened with its one terminal, and nothing before this step added another.
  await expect(sessionTabs).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+t')
  await expect(sessionTabs).toHaveCount(2)
  await expect(sessionTabs.last()).toHaveClass(/tab-bar__tab--active/)
  const newPane = page.locator('.terminal-pane').filter({ visible: true })
  await expect(newPane.locator('.xterm-helper-textarea')).toBeFocused()
  await page.keyboard.type('echo "shell:$0"\n')
  await expect
    .poll(async () => (await readTerminalRows(page)).join('\n'))
    .toContain('shell:/bin/bash')
}

async function namePromptOpensCentred(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Terminal')
  await page.getByLabel('Prompt for session name on creation').check()
  await closeSettingsPanel(page)
  // Proj has the two terminals the shell step left.
  await expect(page.locator('.tab-bar__tab--session')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+t')
  const dialog = page.getByRole('dialog', { name: 'Name this terminal' })
  await expectCentredInWindow(dialog, 'Name this terminal')
  // Escape reaches the dialog only while focus is inside it.
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab-bar__tab--session')).toHaveCount(2)
}

/** Run in the page: how the focused field is painted, and the tokens it should use. */
function fieldPaint(): Record<string, string> {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Terminal name"]')!
  const style = getComputedStyle(field)
  const swatch = document.body.appendChild(document.createElement('div'))
  const token = (name: string) => {
    swatch.style.color = `var(${name})`
    return getComputedStyle(swatch).color
  }
  return {
    background: style.backgroundColor,
    backgroundToken: token('--tm-bg-input'),
    ring: style.outlineColor,
    ringToken: token('--tm-accent-glow'),
    paddingLeft: style.paddingLeft,
  }
}

async function nameFieldThemedAfterRestart(): Promise<void> {
  // The prompt setting survives the restart; Settings, and its sheet, stay unloaded.
  const { userDataDir } = handle
  await closeApp(handle)
  handle = await launchApp(userDataDir)
  const { page } = handle
  await projectGroup(page, 'Proj').click()
  await page.keyboard.press('ControlOrMeta+t')
  const field = page.getByRole('textbox', { name: 'Terminal name' })
  await expect(field).toBeFocused()
  // The ring and the fill are drawn with a transition: read them once it has ended.
  await animationsSettled(page)
  const paint = await page.evaluate(fieldPaint)
  expect(paint.background).toBe(paint.backgroundToken)
  expect(paint.ring, 'the field ring, not the white app-wide one').toBe(paint.ringToken)
  expect(paint.paddingLeft, 'the text clears the edge').not.toBe('0px')
  await page.keyboard.press('Escape')
}

async function theLookChanges(): Promise<void> {
  await test.step(
    '⌘, opens Settings in the middle of the window, with its categories',
    settingsOpensAsAPageWithCategories
  )
  await test.step('the theme switches the UI at once', themeSwitchesAtOnce)
  await test.step(
    "a workspace's theme override takes precedence over the global theme",
    workspaceThemeOverridesGlobal
  )
  await test.step('the scrollback limit is configurable', scrollbackIsConfigurable)
}

async function extensionsAndWorkspacesChange(): Promise<void> {
  await test.step(
    "a list setting is edited one item per line and stored as a list (Foundry's critical paths)",
    listSettingIsStoredAsList
  )
  await test.step(
    "a workspace's extension settings are separate cards with padded headings",
    workspaceExtensionPanelsStandApart
  )
  await test.step('Escape closes Settings', escapeClosesSettings)
  await test.step(
    "a workspace's own Default Shell is the shell its new terminals open in",
    workspaceShellOpensNewTerminals
  )
}

async function aPromptSurvivesARestart(): Promise<void> {
  await test.step(
    'with naming on, a new terminal asks for its name in the middle of the window',
    namePromptOpensCentred
  )
  await test.step(
    'after a restart, the name field is themed before Settings has ever been opened',
    nameFieldThemedAfterRestart
  )
}

test(
  'settings change the theme, a workspace, an extension and the terminal, and survive a restart',
  { tag: '@mac' },
  async () => {
    await theLookChanges()
    await extensionsAndWorkspacesChange()
    await aPromptSurvivesARestart()
  }
)

test('the Settings fields and Integrations cards are drawn inside their padding', async () => {
  await runSteps([
    [
      'a Settings dropdown is the themed field in the UI font, with room for its chevron',
      aDropdownIsTheThemedField,
    ],
    [
      "every Integrations card keeps its buttons inside the card's padding",
      integrationsCardsKeepTheirButtonsInside,
    ],
  ])
})

async function aDropdownIsTheThemedField(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Terminal')
  const select = content(page).locator('#agents-default')
  const label = content(page).locator('label[for="agents-default"]')
  const drawn = await select.evaluate((el) => {
    const style = getComputedStyle(el)
    return {
      appearance: style.appearance,
      font: style.fontFamily,
      paddingTop: style.paddingTop,
      paddingBottom: style.paddingBottom,
      roomForChevron: parseFloat(style.paddingRight) >= 20,
    }
  })
  const labelFont = await label.evaluate((el) => getComputedStyle(el).fontFamily)
  expect(drawn).toEqual({
    appearance: 'none',
    font: labelFont,
    paddingTop: '0px',
    paddingBottom: '0px',
    roomForChevron: true,
  })
}

async function integrationsCardsKeepTheirButtonsInside(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Integrations')
  const cards = content(page).locator('.integrations__tracker')
  await expect(cards.first()).toBeVisible()
  const insets = await cards.evaluateAll((all) =>
    all.flatMap((card) => {
      const outer = card.getBoundingClientRect()
      return [...card.querySelectorAll('.integrations__actions button')].map((button) => {
        const inner = button.getBoundingClientRect()
        return Math.min(inner.left - outer.left, outer.bottom - inner.bottom)
      })
    })
  )
  expect(insets.length).toBeGreaterThan(0)
  for (const inset of insets) expect(inset).toBeGreaterThanOrEqual(12)
}
