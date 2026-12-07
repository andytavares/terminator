import React, { type JSX } from 'react'
import { plural } from '@terminator/extension-sdk'

interface DiffSizeProps {
  additions: number
  deletions: number
  fileCount: number
}

export function DiffSize(props: DiffSizeProps): JSX.Element {
  const { fileCount } = props
  return (
    <span className="rd-num rd-size">
      <span className="rd-add">+{props.additions.toLocaleString('en-US')}</span>{' '}
      <span className="rd-del">−{props.deletions.toLocaleString('en-US')}</span> ·{' '}
      {fileCount.toLocaleString('en-US')} {plural(fileCount, 'file')}
    </span>
  )
}
