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
import { acceptsImages, isChatCapable } from '@shared/gateway/client'
import { GatewayBadge, type GatewayState } from '@/ui/GatewayBadge'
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
  const canAttachImage = acceptsImages(model)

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

  // Drop a staged screenshot if the user switches to a model that cannot read it, rather
  // than sending an attachment that will be ignored or rejected.
  useEffect(() => {
    if (!canAttachImage && pending) {
      setPending(null)
      setNotice(`${modelId} cannot read images. The screenshot was removed.`)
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
                  {m.id}
                  {m.kind === 'vision' ? ' · vision' : ''}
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

      <footer className="border-t border-border p-2.5">
        <div className="mb-2 flex items-center gap-3 text-label uppercase tracking-wider text-text-muted">
          <label className="flex cursor-pointer items-center gap-1.5 hover:text-text-secondary">
            <input
              type="checkbox"
              checked={usePage}
              onChange={(e) => setUsePage(e.target.checked)}
              className="accent-primary"
            />
            Use page
          </label>

          {/*
            The screenshot control only exists for a vision model. Showing it otherwise was
            a footgun: attaching to a text model produced a runtime failure that read as a
            bug in the extension. The gateway tells us via the `kind` field on /v1/models.
          */}
          {canAttachImage ? (
            <>
              <button
                type="button"
                onClick={() => void attachScreenshot()}
                className="uppercase tracking-wider hover:text-primary"
              >
                {pending ? 'Screenshot ready' : 'Attach screenshot'}
              </button>
              {pending && (
                <button
                  type="button"
                  aria-label="Remove screenshot"
                  onClick={() => setPending(null)}
                  className="uppercase tracking-wider text-text-disabled hover:text-text-secondary"
                >
                  Remove
                </button>
              )}
            </>
          ) : (
            models.length > 0 && (
              <span
                title="Activate a vision model in Off Grid AI Desktop to ask about screenshots"
                className="uppercase tracking-wider text-text-disabled"
              >
                No vision model
              </span>
            )
          )}
        </div>

        <div className="flex gap-2">
          <textarea
            aria-label="Message"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submit()
              }
            }}
            placeholder="Ask anything"
            className="flex-1 resize-none rounded-md border border-border bg-background px-2 py-1.5 text-h3 leading-relaxed text-text-secondary placeholder:text-text-disabled focus:border-border-light focus:outline-none"
          />
          {chat.busy ? (
            <button
              type="button"
              onClick={chat.cancel}
              className="h-fit self-end rounded-md border border-border-light px-2.5 py-1 text-label uppercase tracking-wider text-text-secondary hover:border-primary hover:text-primary active:scale-95"
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!draft.trim() || !modelId}
              className="h-fit self-end rounded-md bg-primary px-2.5 py-1 text-label uppercase tracking-wider text-background hover:bg-primary-light active:scale-95 disabled:bg-surface-light disabled:text-text-disabled"
            >
              Send
            </button>
          )}
        </div>
      </footer>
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
