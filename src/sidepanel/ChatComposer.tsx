// The composer with everything it can attach: page context, a screenshot, image mode, and
// voice input. Owns the draft and those toggles; sending goes through the panel's submit.

import { useCallback, useEffect, useState } from 'react'
import { ImageSquare, Microphone, Stop as StopIcon } from '@phosphor-icons/react'
import type { CaptureResult } from '@shared/messaging/contracts'
import { Chip, Composer } from './Composer'
import { IconButton } from './IconButton'
import { rpc } from './rpc'
import type { SubmitRequest } from './useSubmit'
import { useRecorder } from './useRecorder'
import { Spinner } from './ui'

export interface ChatComposerProps {
  readonly busy: boolean
  readonly onCancel: () => void
  readonly canSend: boolean
  readonly canAttachImage: boolean
  readonly enterToSend: boolean
  readonly onNotice: (notice: string | null) => void
  readonly submit: (request: SubmitRequest) => Promise<boolean>
}

export function ChatComposer(props: ChatComposerProps) {
  const [draft, setDraft] = useState('')
  const [usePage, setUsePage] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [imageMode, setImageMode] = useState(false)
  const { onNotice } = props

  const recorder = useRecorder(
    useCallback((text: string) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${text}` : text)), [])
  )
  useEffect(() => {
    if (recorder.error) {
      onNotice(recorder.error)
    }
  }, [recorder.error, onNotice])

  // Drop a staged screenshot if the model switched to one that cannot take it at all.
  useEffect(() => {
    if (!props.canAttachImage && pending) {
      setPending(null)
      onNotice('This model cannot take a screenshot. The attachment was removed.')
    }
  }, [props.canAttachImage, pending, onNotice])

  const attachScreenshot = useCallback(async () => {
    onNotice(null)
    const result = await rpc<CaptureResult>({ type: 'capture' })
    if (result?.ok) {
      setPending(result.dataUrl)
      setImageMode(false)
    } else {
      onNotice(result?.reason ?? 'Could not capture this tab.')
    }
  }, [onNotice])

  const send = useCallback(async () => {
    const sent = await props.submit({
      text: draft,
      withPage: usePage && !imageMode,
      ...(pending && !imageMode ? { image: pending } : {}),
      ...(imageMode ? { mode: 'image' as const } : {})
    })
    if (sent) {
      setDraft('')
      setPending(null)
    }
  }, [props, draft, usePage, pending, imageMode])

  return (
    <Composer
      draft={draft}
      onDraftChange={setDraft}
      onSubmit={() => void send()}
      busy={props.busy}
      onCancel={props.onCancel}
      canSend={Boolean(draft.trim()) && props.canSend}
      usePage={usePage && !imageMode}
      onUsePageChange={setUsePage}
      canAttachImage={props.canAttachImage && !imageMode}
      pendingImage={imageMode ? null : pending}
      onAttachImage={() => void attachScreenshot()}
      onRemoveImage={() => setPending(null)}
      enterToSend={props.enterToSend}
      placeholder={
        recorder.state === 'recording'
          ? 'Listening...'
          : imageMode
            ? 'Describe an image'
            : 'Ask anything'
      }
      menuItems={[
        {
          label: 'Create image',
          icon: <ImageSquare size={16} />,
          checked: imageMode,
          onSelect: () => setImageMode((v) => !v)
        }
      ]}
      chips={
        imageMode && (
          <Chip
            label="Image"
            icon={<ImageSquare size={12} />}
            onRemove={() => setImageMode(false)}
          />
        )
      }
      trailing={
        <MicButton state={recorder.state} onStart={recorder.start} onStop={recorder.stop} />
      }
    />
  )
}

function MicButton(props: {
  state: ReturnType<typeof useRecorder>['state']
  onStart: () => void
  onStop: () => void
}) {
  if (props.state === 'transcribing') {
    return (
      <span className="grid h-8 w-8 place-items-center" title="Transcribing">
        <Spinner />
      </span>
    )
  }
  return props.state === 'recording' ? (
    <IconButton label="Stop recording" active onClick={props.onStop}>
      <StopIcon size={16} weight="fill" />
    </IconButton>
  ) : (
    <IconButton label="Voice input" onClick={props.onStart}>
      <Microphone size={18} />
    </IconButton>
  )
}
