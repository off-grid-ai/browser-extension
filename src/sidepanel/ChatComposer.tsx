// The composer with everything it can attach: page context, a screenshot, image mode, and
// voice input. Owns the draft and those toggles; sending goes through the panel's submit.

import { useCallback, useEffect, useState } from 'react'
import { CursorClick, ImageSquare, Microphone, Stop as StopIcon } from '@phosphor-icons/react'
import type { ChatMode } from '@shared/messaging/port'
import type { CatalogKind } from '@shared/capabilities'
import type { Features } from '@shared/features'
import type { CaptureResult } from '@shared/messaging/contracts'
import { Chip, Composer } from './Composer'
import { IconButton } from './IconButton'
import { rpc } from './rpc'
import { modeRequest, type SubmitRequest } from './useSubmit'
import { useRecorder } from './useRecorder'
import { Spinner } from './ui'
import type { NoticeSink } from './Banner'

export interface ChatComposerProps {
  readonly busy: boolean
  readonly onCancel: () => void
  readonly canSend: boolean
  readonly features: Features
  /** Open the Models screen on a tab, for a feature that needs a model installed. */
  readonly onOpenModels: (kind: CatalogKind) => void
  readonly enterToSend: boolean
  readonly onNotice: NoticeSink
  readonly submit: (request: SubmitRequest) => Promise<boolean>
  /** Text to put in the composer (a message's Edit); a new `at` applies it again. */
  /** The mode on the chip (chat, Agent, Image), as it changes. */
  readonly onModeChange?: (mode: ChatMode) => void
}

export function ChatComposer(props: ChatComposerProps) {
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [mode, setMode] = useState<ChatMode>('chat')
  const imageMode = mode === 'image'
  const agentMode = mode === 'agent'
  const special = mode !== 'chat'
  const toggleMode = (next: ChatMode) => setMode((m) => (m === next ? 'chat' : next))
  const { onNotice, features } = props
  // Permissive for vision on purpose: the gateway under-reports it (see mayAcceptImages).
  const canAttachImage = features.vision !== 'no'

  // The panel sends Edit and Resend in the mode shown here.
  const { onModeChange } = props
  useEffect(() => onModeChange?.(mode), [mode, onModeChange])

  // Leave a mode the current models cannot serve (e.g. switched to a model without tools).
  useEffect(() => {
    if (
      (mode === 'image' && !features.imageGeneration) ||
      (mode === 'agent' && features.tools === 'no')
    ) {
      setMode('chat')
    }
  }, [mode, features.imageGeneration, features.tools])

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
    if (!canAttachImage && pending) {
      setPending(null)
      onNotice('This model cannot take a screenshot. The attachment was removed.')
    }
  }, [canAttachImage, pending, onNotice])

  const attachScreenshot = useCallback(async () => {
    onNotice(null)
    const result = await rpc<CaptureResult>({ type: 'capture' })
    if (result?.ok) {
      setPending(result.dataUrl)
      setMode('chat')
    } else {
      const text = result?.reason ?? 'Could not capture this tab.'
      onNotice(
        result && !result.ok && result.needsAccess
          ? { text, needsAccess: true, retry: () => void attachScreenshot() }
          : text
      )
    }
  }, [onNotice])

  const send = useCallback(async () => {
    const sent = await props.submit({
      text: draft,
      // The page goes along whenever it can be read, as ChatGPT's extension does; the model
      // decides whether the question is about it.
      ...modeRequest(mode),
      ...(pending && !special ? { image: pending } : {})
    })
    if (sent) {
      setDraft('')
      setPending(null)
    }
  }, [props, draft, pending, special, mode])

  return (
    <Composer
      draft={draft}
      onDraftChange={setDraft}
      onSubmit={() => void send()}
      busy={props.busy}
      onCancel={props.onCancel}
      canSend={Boolean(draft.trim()) && props.canSend}
      canAttachImage={canAttachImage && !special}
      pendingImage={special ? null : pending}
      onAttachImage={() => void attachScreenshot()}
      onRemoveImage={() => setPending(null)}
      enterToSend={props.enterToSend}
      placeholder={
        recorder.state === 'recording'
          ? 'Listening...'
          : imageMode
            ? 'Describe an image'
            : agentMode
              ? 'What should I do on this page?'
              : 'Ask anything'
      }
      menuItems={[
        features.imageGeneration
          ? {
              label: 'Create image',
              icon: <ImageSquare size={16} />,
              checked: imageMode,
              onSelect: () => toggleMode('image')
            }
          : {
              label: 'Create image',
              icon: <ImageSquare size={16} />,
              unavailable: true,
              hint: 'Install an image model',
              onSelect: () => props.onOpenModels('image')
            },
        features.tools === 'no'
          ? {
              label: 'Agent',
              icon: <CursorClick size={16} />,
              unavailable: true,
              hint: 'This model cannot call tools',
              onSelect: () => props.onOpenModels('text')
            }
          : {
              label: 'Agent',
              icon: <CursorClick size={16} />,
              checked: agentMode,
              onSelect: () => toggleMode('agent')
            }
      ]}
      chips={
        <>
          {imageMode && (
            <Chip label="Image" icon={<ImageSquare size={12} />} onRemove={() => setMode('chat')} />
          )}
          {agentMode && (
            <Chip label="Agent" icon={<CursorClick size={12} />} onRemove={() => setMode('chat')} />
          )}
        </>
      }
      trailing={
        features.transcription && (
          <MicButton state={recorder.state} onStart={recorder.start} onStop={recorder.stop} />
        )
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
