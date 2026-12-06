import React, { useState } from 'react'
import { Button, Tab, TabList, TabPanel, TabsRoot } from '@terminator/extension-ui'
import { RichContent } from './RichContent'

export interface ComposerProps {
  value: string
  onChange: (value: string) => void
  /** The primary button and Cmd+Enter in the text box. */
  onSubmit: () => void
  submitLabel: React.ReactNode
  /** Where the text goes once submitted, under the box. */
  hint: React.ReactNode
  /** Absent where nothing can be cancelled, such as the conversation's box. */
  onCancel?: () => void
  /** More buttons before the primary one, such as asking the agent instead. */
  actions?: React.ReactNode
  busy?: boolean
  error?: string | null
  textareaRef?: React.Ref<HTMLTextAreaElement>
}

function isSubmitKey(e: React.KeyboardEvent): boolean {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey)
}

type BoxProps = Pick<ComposerProps, 'value' | 'onChange' | 'onSubmit' | 'busy' | 'textareaRef'>

function WriteAndPreview({ value, onChange, onSubmit, busy, textareaRef }: BoxProps) {
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  return (
    <TabsRoot selectedId={tab} onSelect={setTab}>
      <TabList label="Comment">
        <Tab id="write">Write</Tab>
        <Tab id="preview">Preview</Tab>
      </TabList>
      <TabPanel id="write">
        <textarea
          ref={textareaRef}
          className="comment-composer-textarea"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => isSubmitKey(e) && value.trim() && onSubmit()}
          placeholder="Leave a comment…"
          rows={4}
          disabled={busy}
        />
      </TabPanel>
      <TabPanel id="preview">
        <div className="comment-composer-preview">
          {value.trim() && <RichContent>{value}</RichContent>}
          {!value.trim() && <em>Nothing to preview.</em>}
        </div>
      </TabPanel>
    </TabsRoot>
  )
}

function ComposerButtons(props: ComposerProps) {
  return (
    <div className="comment-composer-actions">
      <span className="comment-composer-hint">{props.hint}</span>
      {props.onCancel && (
        <Button variant="ghost" size="sm" onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </Button>
      )}
      {props.actions}
      <Button
        variant="primary"
        size="sm"
        onClick={props.onSubmit}
        disabled={props.busy || !props.value.trim()}
      >
        {props.submitLabel}
      </Button>
    </div>
  )
}

/** The one comment box: Write and Preview, a hint, Cancel, any extra actions, the primary button. */
export function Composer({ textareaRef, ...props }: ComposerProps) {
  return (
    <div className="comment-composer">
      <WriteAndPreview {...props} textareaRef={textareaRef} />
      {props.error && <p className="comment-composer-error">{props.error}</p>}
      <ComposerButtons {...props} />
    </div>
  )
}
