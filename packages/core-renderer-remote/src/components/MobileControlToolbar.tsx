import React, { useState } from 'react'
import { ArrowDown, ArrowUp, CornerDownLeft } from 'lucide-react'

interface Props {
  onKey: (sequence: string) => void
}

const KEYS = [
  { label: 'Ctrl+C', seq: '\x03' },
  { label: 'Ctrl+D', seq: '\x04' },
  { label: 'Tab', seq: '\t' },
  { label: 'Esc', seq: '\x1b' },
  { label: 'Up', seq: '\x1b[A', icon: <ArrowUp size={16} aria-hidden /> },
  { label: 'Down', seq: '\x1b[B', icon: <ArrowDown size={16} aria-hidden /> },
]

/** A command typed on the phone's own keyboard, sent with Return. Empty, it sends Return alone. */
function CommandField({ onKey }: Props) {
  const [command, setCommand] = useState('')
  return (
    <form
      className="mobile-command"
      onSubmit={(e) => {
        e.preventDefault()
        onKey(`${command}\r`)
        setCommand('')
      }}
    >
      <input
        className="mobile-command__field"
        aria-label="Type a command"
        placeholder="Type a command"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={command}
        onChange={(e) => setCommand(e.target.value)}
      />
      <button className="mobile-command__send" type="submit" aria-label="Send">
        <CornerDownLeft size={18} aria-hidden />
      </button>
    </form>
  )
}

export function MobileControlToolbar({ onKey }: Props) {
  return (
    <div className="mobile-controls">
      <Keys onKey={onKey} />
      <CommandField onKey={onKey} />
    </div>
  )
}

function Keys({ onKey }: Props) {
  return (
    <div className="mobile-toolbar">
      {KEYS.map(({ label, seq, icon }) => (
        <button
          key={label}
          className="mobile-toolbar__btn"
          onPointerDown={(e) => {
            e.preventDefault()
            onKey(seq)
          }}
          aria-label={label}
        >
          {icon ?? label}
        </button>
      ))}
    </div>
  )
}
