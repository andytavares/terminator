import React, { useState } from 'react'
import { Square } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { ConfirmDialog } from '../ConfirmDialog'

interface DialogProps {
  worktree: string
  onClose: () => void
}

/** Asks before stopping one worktree's environment, which frees its place under Max running. */
export function StopEnvironmentDialog({ worktree, onClose }: DialogProps): React.JSX.Element {
  return (
    <ConfirmDialog
      title="Stop this environment?"
      description="Its VM stops. Anything stored only inside it is lost."
      confirmLabel="Stop"
      danger
      onConfirm={() => {
        void window.electronAPI.environments.down({ worktree })
        onClose()
      }}
      onClose={onClose}
    />
  )
}

/** Asks before rebuilding one worktree's environment from its cached image. */
export function ResetEnvironmentDialog({ worktree, onClose }: DialogProps): React.JSX.Element {
  return (
    <ConfirmDialog
      title="Reset this environment?"
      description="It is rebuilt from the cached image. Anything stored only inside it is lost."
      confirmLabel="Reset"
      danger
      onConfirm={() => {
        void window.electronAPI.environments.reset({ worktree })
        onClose()
      }}
      onClose={onClose}
    />
  )
}

export function StopEnvironmentButton({ worktree }: { worktree: string }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button variant="danger" icon={Square} onClick={() => setAsking(true)}>
        Stop
      </Button>
      {asking && <StopEnvironmentDialog worktree={worktree} onClose={() => setAsking(false)} />}
    </>
  )
}
