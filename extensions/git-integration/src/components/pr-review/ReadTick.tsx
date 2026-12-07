import React from 'react'
import './review-layout.css'

type ReadState = 'read' | 'part' | 'none'

const READ_LABEL: Record<ReadState, string> = {
  read: 'Read',
  part: 'Partly read',
  none: 'Not read',
}

function readStateOf(read: number, total: number): ReadState {
  if (total > 0 && read >= total) return 'read'
  return read > 0 ? 'part' : 'none'
}

/** The read tick shared by the chapter rail and the reading plan: empty, half or filled. */
export function ReadTick({ read, total }: { read: number; total: number }) {
  const state = readStateOf(read, total)
  return <span role="img" aria-label={READ_LABEL[state]} className="read-tick" data-read={state} />
}
