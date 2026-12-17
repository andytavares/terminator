/**
 * @terminator/extension-ui — the shared UI floor.
 *
 * One dialog, one confirmation, one toast, one empty state, one icon button and
 * one layer scale, used by the core application and by every extension. The
 * Extension API published 31 colour tokens and no components, so all five
 * extensions built their own and disagreed with each other about what a
 * keypress means; this is the piece that was missing. Since ADR 098 it is the
 * design system: it also holds the tokens (`tokens.css`), a button, tabs, a
 * segmented control, Markdown, relative time and polling.
 */

export { ModalShell } from './ModalShell'
export type { ModalShellProps } from './ModalShell'

export { Dialog, DialogActionButton } from './Dialog'
export type { DialogAction, DialogProps } from './Dialog'

export { Button } from './Button'
export type { ButtonProps, ButtonSize, ButtonVariant } from './Button'

export { Tab, TabList, TabPanel, Tabs, TabsRoot } from './Tabs'
export type {
  TabItem,
  TabListProps,
  TabOrientation,
  TabPanelProps,
  TabProps,
  TabsProps,
  TabsRootProps,
} from './Tabs'

export { SegmentedControl } from './SegmentedControl'
export type { SegmentedControlProps, SegmentedOption } from './SegmentedControl'

export { Kbd } from './Kbd'
export { StatusDot } from './StatusDot'
export type { StatusDotProps, StatusTone } from './StatusDot'
export { Chip } from './Chip'
export type { ChipProps, ChipTone } from './Chip'
export { ToolCard } from './ToolCard'
export type { ToolCardProps, ToolCardStatus } from './ToolCard'
export { StateTag } from './StateTag'
export type { StateTagProps, StateTagState } from './StateTag'
export { AskSheet } from './AskSheet'
export type { AskSheetAction, AskSheetChoice, AskSheetProps } from './AskSheet'
export { StageBar, WORK_STAGES } from './StageBar'
export type { StageBarProps, WorkStage } from './StageBar'
export { AskDock } from './AskDock'
export type { AskDockProps, AskDockAnswer } from './AskDock'
export { TopBar } from './TopBar'
export type { TopBarProps } from './TopBar'
export { Sparkline } from './Sparkline'
export type { SparklineProps, SparklineTone } from './Sparkline'
export { MetricCard } from './MetricCard'
export type { MetricCardProps } from './MetricCard'
export { DataTable } from './DataTable'
export type { DataTableColumn, DataTableGroup, DataTableProps, DataTableSort } from './DataTable'
export { ShareBar } from './ShareBar'
export type { Share, ShareBarProps, ShareTone } from './ShareBar'
export { Drawer } from './Drawer'
export type { DrawerProps } from './Drawer'
export { Checkbox } from './Checkbox'
export type { CheckboxProps } from './Checkbox'

export { ListInput, listItems } from './ListInput'
export type { ListInputProps } from './ListInput'

export { Markdown } from './Markdown'
export type { MarkdownProps } from './Markdown'
export { CodeBlock } from './CodeBlock'
export type { CodeBlockProps } from './CodeBlock'

export { RelativeTime } from './RelativeTime'
export type { RelativeTimeProps } from './RelativeTime'
export { formatRelativeTime } from './relative-time'
export type { TimeInput } from './relative-time'

export { usePolling, everyWhileVisible } from './usePolling'

export { Popover } from './Popover'
export type { PopoverProps } from './Popover'

export { Menu, MenuItem } from './Menu'
export type { MenuItemProps, MenuProps } from './Menu'

export { CommandMenu } from './CommandMenu'
export type { CommandMenuOption, CommandMenuProps } from './CommandMenu'

export { ConfirmDialog } from './ConfirmDialog'
export type { ConfirmDialogProps } from './ConfirmDialog'

export { ConfirmButton } from './ConfirmButton'
export type { ConfirmButtonProps } from './ConfirmButton'

export { Toast, ToastRegion } from './Toast'
export { installIconTooltips } from './icon-tooltips'
export { PushedToasts } from './PushedToasts'
export type { PushedNotice, PushedToastsProps } from './PushedToasts'
export { createToastStore } from './toast-store'
export type { QueuedToast, ToastQueue } from './toast-store'
export type { ToastItem, ToastProps, ToastRegionProps, ToastTone } from './Toast'

export { EmptyState } from './EmptyState'
export type { EmptyStateProps } from './EmptyState'

export { IconButton } from './IconButton'
export type { IconButtonProps, IconButtonSize } from './IconButton'

export { LAYERS, LAYER_NAMES, layerCssDeclarations, layerCssVar, layerValue } from './layers'
export type { LayerName } from './layers'

export { useCloseOnOutsidePress } from './useCloseOnOutsidePress'

export { hunksFromUnifiedDiff, linesFromTexts } from './diff-lines'

export { DiffSurface, LaneNote } from './DiffSurface'
export type {
  DiffSurfaceEdge,
  DiffSurfaceHunk,
  DiffSurfaceLine,
  DiffSurfaceProps,
  DiffSurfaceRowProps,
  DiffSurfaceSpan,
  Lane,
  LaneNoteProps,
} from './DiffSurface'
