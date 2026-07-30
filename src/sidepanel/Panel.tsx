// The chat panel.
//
// Renders immediately and resolves the gateway underneath (CLAUDE.md "Design"). Everything
// it decides is delegated: transcript folding to chat-state.ts, request shaping to
// shared/chat/prompt.ts, image policy to shared/screenshot/encode.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { CaptureResult, Model, PageTextResult, ProbeResult } from '@shared/messaging/contracts'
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
  const [model, setModel] = useState('')
  const [usePage, setUsePage] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const chat = useChat()
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    void ask<ProbeResult>('probe').then((result) => {
      if (cancelled || !result) {
        setGateway('down')
        return
      }
      if (result.reachable) {
        setGateway('up')
        setModels(result.models)
        setModel((current) => current || (result.models[0]?.id ?? ''))
      } else {
        setGateway('down')
        setNotice(result.error.message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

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
    if (!draft.trim() || chat.busy || !model) {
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
      model,
      ...(pageText === undefined ? {} : { pageText }),
      ...(pending === null ? {} : { imageDataUrl: pending })
    })
    setDraft('')
    setPending(null)
  }, [draft, chat, model, usePage, pending])

  return (
    <main className="flex h-full flex-col bg-neutral-950 text-neutral-100">
      <header className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
        <h1 className="text-xs font-medium tracking-tight">Off Grid AI</h1>
        <div className="flex items-center gap-2">
          {models.length > 0 && (
            <select
              aria-label="Model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="max-w-[140px] truncate bg-neutral-900 px-1 py-0.5 text-[10px] text-neutral-300"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
          )}
          <GatewayBadge state={gateway} />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {/*
          The empty state is a hint only. It deliberately does NOT repeat `notice` — the
          status line below owns that, and rendering the same sentence in two places puts
          two matching nodes on screen, which is both confusing and ambiguous to assert on.
        */}
        {chat.messages.length === 0 && gateway !== 'down' && (
          <p className="text-xs leading-relaxed text-neutral-500">
            Ask about this page, or attach a screenshot. Runs on your machine.
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {chat.messages.map((message, i) => (
            <Bubble key={i} message={message} />
          ))}
        </ul>
        <div ref={endRef} />
      </div>

      {/*
        Rendered whenever there is a notice, NOT only once the transcript is non-empty.
        Gating it on message count meant the most likely failure — asking about a page on
        the very first message and being denied tab access — displayed nothing at all, so
        the Send click looked like it did nothing.
      */}
      {notice && (
        <p role="status" className="px-3 pb-1 text-[11px] text-amber-400">
          {notice}
        </p>
      )}

      <footer className="border-t border-neutral-800 p-2">
        <div className="mb-2 flex items-center gap-3 text-[10px] text-neutral-400">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={usePage}
              onChange={(e) => setUsePage(e.target.checked)}
            />
            Use page
          </label>
          <button type="button" onClick={attachScreenshot} className="hover:text-neutral-200">
            {pending ? 'Screenshot attached' : 'Attach screenshot'}
          </button>
          {pending && (
            <button
              type="button"
              aria-label="Remove screenshot"
              onClick={() => setPending(null)}
              className="text-neutral-500 hover:text-neutral-200"
            >
              Remove
            </button>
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
            className="flex-1 resize-none bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-600"
          />
          {chat.busy ? (
            <button
              type="button"
              onClick={chat.cancel}
              className="self-end bg-neutral-800 px-2 py-1 text-xs text-neutral-200"
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!draft.trim() || !model}
              className="self-end bg-neutral-100 px-2 py-1 text-xs text-neutral-950 disabled:opacity-30"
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
    <li className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider text-neutral-600">
        {isUser ? 'You' : 'Off Grid'}
      </span>
      <div className="whitespace-pre-wrap text-xs leading-relaxed text-neutral-200">
        {message.content}
        {message.streaming && message.content.length === 0 && (
          <span className="text-neutral-600">Thinking</span>
        )}
      </div>
      {message.error && <span className="text-[11px] text-amber-400">{message.error}</span>}
    </li>
  )
}
