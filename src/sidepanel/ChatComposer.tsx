// The composer with everything it can attach: page context, a screenshot, image mode, and
// voice input. Owns the draft and those toggles; sending goes through the panel's submit.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  CursorClick,
  ImageSquare,
  Microphone,
  MicrophoneSlash,
  Stop as StopIcon
} from '@phosphor-icons/react'
import type { ChatMode } from '@shared/messaging/port'
import type { CatalogKind } from '@shared/capabilities'
import type { Features } from '@shared/features'
import type { CaptureResult } from '@shared/messaging/contracts'
import { Chip, Composer, type MenuItem } from './Composer'
import { panelReadiness, type PanelNeed } from '@shared/readiness'
import { UPDATE_DESKTOP } from '@shared/desktop/settings-options'
import { QueuedMessages } from './QueuedMessages'
import { composerMode, composerPlaceholder, sendNowKeys, type Queued } from './composer-keys'
import { IconButton } from './IconButton'
import { rpc } from './rpc'
import { modeRequest, type SubmitRequest } from './useSubmit'
import { useRecorder } from './useRecorder'
import { Spinner } from './ui'
import type { NoticeSink } from './Banner'
import { SWAP } from './chat-motion'

export interface ChatComposerProps {
  readonly busy: boolean
  /** The next step offered after an Agent run (Tab takes it). */
  readonly suggestion?: string
  /** Stops the reply to send something now; what is queued then goes. */
  readonly onCancel: () => void
  /** The Stop button: the reply stops and the queue waits. */
  readonly onStop: () => void
  readonly canSend: boolean
  readonly features: Features
  /** Open the Models screen on a tab, for a feature that needs a model installed. */
  readonly onOpenModels: (kind: CatalogKind) => void
  readonly enterToSend: boolean
  readonly onNotice: NoticeSink
  readonly submit: (request: SubmitRequest) => Promise<boolean>
  /** Messages written while a reply runs, and what can be done with them. */
  readonly queue: readonly Queued[]
  readonly onQueue: (text: string, now?: boolean) => void
  readonly onUnqueue: (index: number) => void
  readonly onSendQueuedNow: (index: number) => void
  /** The mode on the chip (chat, Agent, Image), as it changes. */
  readonly onModeChange?: (mode: ChatMode) => void
  /** Settings › Features: off, Dictation leaves the mic out and Assistant leaves Agent out. */
  readonly switches?: { readonly dictation: boolean; readonly assistant: boolean }
}

/** With Assistant switched off, Agent is never the mode, even when it was picked. */
function switchedMode(mode: ChatMode, assistantOn: boolean): ChatMode {
  return mode === 'agent' && !assistantOn ? 'chat' : mode
}

/** The Agent entry: gone with Assistant off, a reason when the desktop can't run it, else the toggle. */
function agentItem(o: {
  readonly on: boolean
  readonly features: ChatComposerProps['features']
  readonly checked: boolean
  readonly needs: (need: PanelNeed, item: Pick<MenuItem, 'label' | 'icon'>) => MenuItem
  readonly onSelect: () => void
}): MenuItem | null {
  if (!o.on) {
    return null
  }
  if (o.features.tools === 'no') {
    return {
      ...o.needs('tools', { label: 'Agent', icon: <CursorClick size={16} /> }),
      // The desktop's own reason, when it gave one, is more exact than the general line.
      ...(o.features.reasonIfNot && o.features.reasonIfNot !== UPDATE_DESKTOP
        ? { hint: o.features.reasonIfNot }
        : {})
    }
  }
  return {
    label: 'Agent',
    icon: <CursorClick size={16} />,
    checked: o.checked,
    onSelect: o.onSelect
  }
}

export function ChatComposer(props: ChatComposerProps) {
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const { onNotice, features } = props
  // Null until the user picks: Agent by default when the model calls tools (composer-keys.ts).
  const [chosen, setChosen] = useState<ChatMode | null>(null)
  const dictationOn = props.switches?.dictation ?? true
  const assistantOn = props.switches?.assistant ?? true
  const mode = switchedMode(composerMode(chosen, features), assistantOn)
  const imageMode = mode === 'image'
  const agentMode = mode === 'agent'
  const special = mode !== 'chat'
  const toggleMode = (next: ChatMode) => setChosen(mode === next ? 'chat' : next)
  // Desktop confirms image input for its active model.
  const canAttachImage = features.vision === 'yes'
  /** A mode the desktop's models cannot run: it stays in the menu, says why, and opens Models. */
  const needs = (need: PanelNeed, item: Pick<MenuItem, 'label' | 'icon'>): MenuItem => {
    const { line, step } = panelReadiness(need, features, true)
    return {
      ...item,
      unavailable: true,
      hint: line,
      onSelect: () => props.onOpenModels(step?.tab ?? 'text')
    }
  }

  // The panel sends Edit and Resend in the mode shown here.
  const { onModeChange } = props
  useEffect(() => onModeChange?.(mode), [mode, onModeChange])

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
      setChosen('chat')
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

  // While a reply runs: Enter queues the draft; Cmd/Ctrl+Enter stops the reply and sends it.
  const queueDraft = (now: boolean) => {
    if (draft.trim()) {
      props.onQueue(draft, now)
      setDraft('')
    }
    if (now) {
      props.onCancel()
    }
  }
  const keys = sendNowKeys(navigator.platform)

  return (
    <Composer
      draft={draft}
      onQueue={() => queueDraft(false)}
      onSendNow={() => queueDraft(true)}
      above={
        <QueuedMessages
          queue={props.queue}
          sendNowKeys={keys}
          onSendNow={(i) => {
            props.onSendQueuedNow(i)
            props.onCancel()
          }}
          onRemove={props.onUnqueue}
        />
      }
      onDraftChange={setDraft}
      onSubmit={() => void send()}
      busy={props.busy}
      onCancel={props.onStop}
      canSend={Boolean(draft.trim()) && props.canSend}
      canAttachImage={canAttachImage && !special}
      pendingImage={special ? null : pending}
      onAttachImage={() => void attachScreenshot()}
      onRemoveImage={() => setPending(null)}
      enterToSend={props.enterToSend}
      {...(props.suggestion ? { suggestion: props.suggestion } : {})}
      placeholder={composerPlaceholder({
        recording: recorder.state === 'recording',
        busy: props.busy,
        mode,
        sendNowKeys: keys
      })}
      menuItems={[
        features.imageGeneration
          ? {
              label: 'Create image',
              icon: <ImageSquare size={16} />,
              checked: imageMode,
              onSelect: () => toggleMode('image')
            }
          : needs('image', { label: 'Create image', icon: <ImageSquare size={16} /> }),
        agentItem({
          on: assistantOn,
          features,
          checked: agentMode,
          needs,
          onSelect: () => toggleMode('agent')
        })
      ].filter((item) => item !== null)}
      chips={
        <>
          {imageMode && (
            <Chip
              label="Image"
              icon={<ImageSquare size={12} />}
              onRemove={() => setChosen('chat')}
            />
          )}
          {agentMode && (
            <Chip
              label="Agent"
              icon={<CursorClick size={12} />}
              onRemove={() => setChosen('chat')}
            />
          )}
        </>
      }
      {...(canAttachImage
        ? {}
        : { attachUnavailable: needs('vision', { label: 'Attach screenshot', icon: null }) })}
      trailing={
        !dictationOn ? undefined : features.transcription ? (
          <MicButton state={recorder.state} onStart={recorder.start} onStop={recorder.stop} />
        ) : (
          // No speech model: the mic stays, says what it needs, and opens Models on that tab.
          <IconButton
            label={`Voice input. ${panelReadiness('speech', features).line}`}
            onClick={() => props.onOpenModels('transcription')}
          >
            <MicrophoneSlash size={18} />
          </IconButton>
        )
      }
    />
  )
}

/** Voice input: the mic turns into Stop while recording (with a listening ring), then works. */
function MicButton(props: {
  state: ReturnType<typeof useRecorder>['state']
  onStart: () => void
  onStop: () => void
}) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={props.state} className="relative grid" {...SWAP}>
        <MicState {...props} />
      </motion.span>
    </AnimatePresence>
  )
}

function MicState(props: {
  state: ReturnType<typeof useRecorder>['state']
  onStart: () => void
  onStop: () => void
}): ReactNode {
  if (props.state === 'transcribing') {
    return (
      <span className="grid h-8 w-8 place-items-center" title="Transcribing" data-loading="true">
        <Spinner />
      </span>
    )
  }
  return props.state === 'recording' ? (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-primary/20 [animation-duration:1.6s]"
      />
      <IconButton label="Stop recording" active onClick={props.onStop}>
        <StopIcon size={16} weight="fill" />
      </IconButton>
    </>
  ) : (
    <IconButton label="Voice input" onClick={props.onStart}>
      <Microphone size={18} />
    </IconButton>
  )
}
