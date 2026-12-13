import React, { useState } from 'react'
import { Square } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { ConfirmDialog } from '../ConfirmDialog'

/** Stops one worktree's environment after asking, which frees its place under Max running. */
export function StopEnvironmentButton({ worktree }: { worktree: string }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button icon={Square} onClick={() => setAsking(true)}>
        Stop
      </Button>
      {asking && (
        <ConfirmDialog
          title="Stop this environment?"
          description="Its VM stops. Anything stored only inside it is lost."
          confirmLabel="Stop"
          danger
          onConfirm={() => {
            void window.electronAPI.environments.down({ worktree })
            setAsking(false)
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  )
}
