import React from 'react'
import { FileText, GitMerge, GitPullRequest, Ticket, type LucideIcon } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { useIntegrationsStore } from '../../stores/integrations.store'
import { taskOutputsOf, type TaskOutput } from './thread-format'
import { openLinkExternally } from './thread-actions'
import { recordUse } from '../../usage/record'
import type { WorkThread } from '../../home/work-threads'
import './ThreadDrawer.css'

const OUTPUT_ICONS: Record<TaskOutput['kind'], LucideIcon> = {
  'pull-request': GitPullRequest,
  'merged-pull-request': GitMerge,
  page: FileText,
  ticket: Ticket,
}

/** The task's outputs, its ticket among them once the tracker has it. */
export function useTaskOutputs(thread: WorkThread): TaskOutput[] {
  const ticket = useIntegrationsStore((s) => s.issuesByKey.get(thread.key) ?? undefined)
  return taskOutputsOf(thread, ticket)
}

/** One chip per output, each opened in the browser. */
export function OutputChips({ outputs }: { outputs: TaskOutput[] }): React.JSX.Element {
  return (
    <>
      {outputs.map((output) => (
        <Button
          key={output.url}
          size="sm"
          icon={OUTPUT_ICONS[output.kind]}
          onClick={() => {
            recordUse('core.home.task-output', 'click')
            openLinkExternally(output.url)
          }}
        >
          {output.label}
          {output.detail && (
            <>
              {' '}
              <span className="task-output__detail">{output.detail}</span>
            </>
          )}
        </Button>
      ))}
    </>
  )
}
