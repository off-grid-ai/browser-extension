// The chat panel.
//
// Renders immediately and resolves the gateway underneath (CLAUDE.md "Design"). Everything
// it decides is delegated: transcript folding to chat-state.ts, request shaping to
// shared/chat/prompt.ts, image policy to shared/screenshot/encode.ts, model capability to
// shared/gateway/client.ts.
//
// Styling follows the desktop repo's docs/DESIGN.md, via the tokens in ui/theme.css:
// font-mono throughout, bg-background base, hairline borders, ONE accent (emerald) used
// sparingly, rounded-md, tiny uppercase muted section labels, everything transitioned.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { CaptureResult, Model, PageTextResult, ProbeResult } from '@shared/messaging/contracts'
import {
  advertisesVision,
  isChatCapable,
  mayAcceptImages,
  modelLabel
} from '@shared/gateway/client'
import { GatewayBadge, type GatewayState } from '@/ui/GatewayBadge'
import { Composer } from './Composer'
import { useChat, type Message } from './useChat'

async function ask<T>(type: 'probe' | 'pageText' | 'capture'): Promise<T | null> {
  try {
    const reply = await browser.runtime.sendMessage(envelope({ type }))
    return ((reply as { payload?: T } | undefined)?.payload ?? null) as T | null
  } catch {
    return null
  }
}

export function Panel() {
  const [gateway, setGateway] = useState<GatewayState>('checking')
  const [models, setModels] = useState<Model[]>([])
  const [modelId, setModelId] = useState('')
  const [usePage, setUsePage] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const chat = useChat()
  const endRef = useRef<HTMLDivElement>(null)

  const model = useMemo(() => models.find((m) => m.id === modelId), [models, modelId])
  // Permissive on purpose: the gateway under-reports vision (see mayAcceptImages), so a
  // strict kind === 'vision' gate hid the feature from models that actually support it.
  const canAttachImage = mayAcceptImages(model)

  useEffect(() => {
    let cancelled = false
    void ask<ProbeResult>('probe').then((result) => {
      if (cancelled || !result) {
        setGateway('down')
        return
      }
      if (result.reachable) {
        setGateway('up')
        // Only models that can take a chat turn. An image or transcription engine in this
        // picker is a guaranteed failed request.
        const usable = result.models.filter(isChatCapable)
        setModels(usable)
        setModelId((current) => current || (usable[0]?.id ?? ''))
      } else {
        setGateway('down')
        setNotice(result.error.message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Drop a staged screenshot if the user switches to a model that cannot take one at all
  // (an image or transcription engine), rather than sending an attachment that must fail.
  useEffect(() => {
    if (!canAttachImage && pending) {
      setPending(null)
      setNotice(`${modelLabel(modelId)} cannot take a screenshot. The attachment was removed.`)
    }
  }, [canAttachImage, pending, modelId])

  // Follow the stream. Only while busy, so reading back through a finished transcript is
  // not yanked to the bottom.
  useEffect(() => {
    if (chat.busy) {
      endRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [chat.messages, chat.busy])

  const attachScreenshot = useCallback(async () => {
    setNotice(null)
    const result = await ask<CaptureResult>('capture')
    if (!result?.ok) {
      setNotice(result?.reason ?? 'Could not capture this tab.')
      return
    }
    setPending(result.dataUrl)
  }, [])

  const submit = useCallback(async () => {
    if (!draft.trim() || chat.busy || !modelId) {
      return
    }
    setNotice(null)

    let pageText: string | undefined
    if (usePage) {
      const result = await ask<PageTextResult>('pageText')
      if (result?.ok) {
        pageText = result.text
      } else {
        // Say so rather than silently sending a context-free question — the user asked
        // about the page and would otherwise read the answer as being about it.
        setNotice(result?.reason ?? 'Could not read this page.')
        return
      }
    }

    chat.send(draft, {
      model: modelId,
      ...(pageText === undefined ? {} : { pageText }),
      ...(pending === null ? {} : { imageDataUrl: pending })
    })
    setDraft('')
    setPending(null)
  }, [draft, chat, modelId, usePage, pending])

  return (
    <main className="flex h-full flex-col bg-background font-mono text-text">
      <header className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <h1 className="text-h3 font-light tracking-tight text-text">Off Grid AI</h1>
        <div className="flex items-center gap-2.5">
          {/*
            Starting a fresh conversation. `clear` existed on the hook from the start but was
            never wired to anything, so there was no way to begin a new chat without
            reinstalling — the transcript just grew. Hidden while empty: nothing to clear.
          */}
          {chat.messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                chat.clear()
                setNotice(null)
                setPending(null)
              }}
              className="text-label uppercase tracking-wider text-text-disabled hover:text-primary"
            >
              New chat
            </button>
          )}
          {models.length > 0 && (
            <select
              aria-label="Model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="max-w-[150px] truncate rounded-md border border-border bg-background px-1.5 py-0.5 text-label text-text-secondary focus:border-border-light focus:outline-none"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {modelLabel(m.id)}
                  {advertisesVision(m) ? ' · vision' : ''}
                </option>
              ))}
            </select>
          )}
          <GatewayBadge state={gateway} />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {chat.messages.length === 0 && gateway !== 'down' && (
          <p className="text-meta leading-relaxed text-text-muted">
            Ask about this page, or attach a screenshot. Runs on your machine.
          </p>
        )}

        <ul className="flex flex-col gap-4">
          {chat.messages.map((message, i) => (
            <Bubble key={i} message={message} />
          ))}
        </ul>
        <div ref={endRef} />
      </div>

      {/*
        Rendered whenever there is a notice, NOT only once the transcript is non-empty.
        Gating it on message count meant the most likely failure — asking about a page on
        the very first message and being denied tab access — displayed nothing at all.
      */}
      {notice && (
        <p role="status" className="px-3 pb-1.5 text-meta leading-relaxed text-text-secondary">
          {notice}
        </p>
      )}

      <Composer
        draft={draft}
        onDraftChange={setDraft}
        onSubmit={() => void submit()}
        busy={chat.busy}
        onCancel={chat.cancel}
        canSend={Boolean(draft.trim()) && Boolean(modelId)}
        usePage={usePage}
        onUsePageChange={setUsePage}
        canAttachImage={canAttachImage}
        hasPendingImage={pending !== null}
        onAttachImage={() => void attachScreenshot()}
        onRemoveImage={() => setPending(null)}
        modelsLoaded={models.length > 0}
      />
    </main>
  )
}

function Bubble({ message }: { message: Message }) {
  const isUser = message.role === 'user'
  return (
    <li className="flex flex-col gap-1.5">
      <span className="text-label uppercase tracking-wider text-text-disabled">
        {isUser ? 'You' : 'Off Grid'}
      </span>
      <div className="whitespace-pre-wrap text-h3 leading-relaxed text-text-secondary">
        {message.content}
        {message.streaming && message.content.length === 0 && (
          <span className="text-text-disabled">···</span>
        )}
      </div>
      {/* Error text is muted, not amber. One accent only, and status is never colour-coded
          (docs/DESIGN.md anti-patterns) — red is reserved for destructive actions. */}
      {message.error && <span className="text-meta text-text-muted">{message.error}</span>}
    </li>
  )
}
