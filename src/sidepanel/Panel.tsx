// The chat panel.
//
// Renders immediately and resolves the gateway underneath (CLAUDE.md "Design"). Everything
// it decides is delegated: transcript folding to chat-state.ts, the library to
// shared/chat/library.ts, request shaping to shared/chat/prompt.ts, model capability to
// shared/gateway/client.ts. This file only composes the surfaces.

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
import type { GatewayState } from '@/ui/GatewayBadge'
import { Composer } from './Composer'
import { EmptyState, type Starter } from './EmptyState'
import { Header } from './Header'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import { usePrefs } from './usePrefs'
import { HistoryDrawer } from './HistoryDrawer'
import { Transcript } from './Transcript'
import { useChat } from './useChat'

async function ask<T>(type: 'probe' | 'pageText' | 'capture'): Promise<T | null> {
  try {
    const reply = await browser.runtime.sendMessage(envelope({ type }))
    return ((reply as { payload?: T } | undefined)?.payload ?? null) as T | null
  } catch {
    return null
  }
}

const pickerLabel = (m: Model) => `${modelLabel(m.id)}${advertisesVision(m) ? ' · vision' : ''}`

export function Panel() {
  const [gateway, setGateway] = useState<GatewayState>('checking')
  const [models, setModels] = useState<Model[]>([])
  const [modelId, setModelId] = useState('')
  const [usePage, setUsePage] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [view, setView] = useState<'chat' | 'models' | 'settings'>('chat')
  const [prefs, setPrefs] = usePrefs()

  const chat = useChat()
  const endRef = useRef<HTMLDivElement>(null)

  const model = useMemo(() => models.find((m) => m.id === modelId), [models, modelId])
  // Permissive on purpose: the gateway under-reports vision (see mayAcceptImages).
  const canAttachImage = mayAcceptImages(model)

  const probe = useCallback((isCancelled: () => boolean = () => false) => {
    void ask<ProbeResult>('probe').then((result) => {
      if (isCancelled()) {
        return
      }
      if (!result) {
        setGateway('down')
        return
      }
      if (result.reachable) {
        setGateway('up')
        // Only models that can take a chat turn.
        const usable = result.models.filter(isChatCapable)
        setModels(usable)
        setModelId((current) =>
          usable.some((m) => m.id === current) ? current : (usable[0]?.id ?? '')
        )
      } else {
        setGateway('down')
        setNotice(result.error.message)
      }
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    probe(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [probe])

  useEffect(() => {
    if (!canAttachImage && pending) {
      setPending(null)
      setNotice(`${modelLabel(modelId)} cannot take a screenshot. The attachment was removed.`)
    }
  }, [canAttachImage, pending, modelId])

  // Follow the stream, and jump to the end when a chat is opened.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [chat.messages, chat.chatId])

  const attachScreenshot = useCallback(async () => {
    setNotice(null)
    const result = await ask<CaptureResult>('capture')
    if (!result?.ok) {
      setNotice(result?.reason ?? 'Could not capture this tab.')
      return
    }
    setPending(result.dataUrl)
  }, [])

  /** Page text for this turn, or undefined. Throws a user-facing reason on failure. */
  const readPage = useCallback(async (): Promise<string> => {
    const result = await ask<PageTextResult>('pageText')
    if (!result?.ok) {
      // Say so rather than silently sending a context-free question — the user asked about
      // the page and would otherwise read the answer as being about it.
      throw new Error(result?.reason ?? 'Could not read this page.')
    }
    return result.text
  }, [])

  const submit = useCallback(
    async (text: string, withPage: boolean) => {
      if (!text.trim() || chat.busy || !modelId) {
        return
      }
      setNotice(null)
      let pageText: string | undefined
      try {
        pageText = withPage ? await readPage() : undefined
      } catch (error) {
        setNotice((error as Error).message)
        return
      }
      chat.send(text, {
        model: modelId,
        ...(pageText === undefined ? {} : { pageText }),
        ...(pending === null ? {} : { imageDataUrl: pending })
      })
      setDraft('')
      setPending(null)
    },
    [chat, modelId, pending, readPage]
  )

  const onStarter = useCallback(
    (starter: Starter) => void submit(starter.prompt, starter.usesPage || usePage),
    [submit, usePage]
  )

  const startNew = useCallback(() => {
    chat.newChat()
    setNotice(null)
    setPending(null)
    setHistoryOpen(false)
  }, [chat])

  return (
    <main className="relative flex h-full flex-col bg-background font-mono text-text">
      <Header
        gateway={gateway}
        models={models}
        modelId={modelId}
        onModelChange={setModelId}
        label={pickerLabel}
        onOpenHistory={() => setHistoryOpen(true)}
        onNewChat={startNew}
        canStartNew={chat.messages.length > 0}
        onOpenSettings={() => setView('settings')}
      />

      {view === 'models' && (
        <ModelsScreen onBack={() => setView('chat')} onChanged={() => probe()} />
      )}
      {view === 'settings' && (
        <SettingsScreen
          onBack={() => setView('chat')}
          prefs={prefs}
          onPrefs={setPrefs}
          chatCount={chat.library.chats.length}
          onDeleteAllChats={chat.deleteAllChats}
        />
      )}

      {historyOpen && (
        <HistoryDrawer
          library={chat.library}
          activeId={chat.chatId}
          onOpen={(id) => {
            chat.openChat(id)
            setNotice(null)
            setHistoryOpen(false)
          }}
          onDelete={chat.deleteChat}
          onNewChat={startNew}
          onClose={() => setHistoryOpen(false)}
          onNavigate={(next) => {
            setHistoryOpen(false)
            setView(next)
          }}
        />
      )}

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {chat.messages.length === 0 ? (
          gateway !== 'down' && <EmptyState disabled={!modelId} onStarter={onStarter} />
        ) : (
          <Transcript
            messages={chat.messages}
            busy={chat.busy}
            onRegenerate={() => chat.regenerate({ model: modelId })}
          />
        )}
        <div ref={endRef} />
      </div>

      {/* Rendered whenever there is a notice, including before the first message. */}
      {notice && (
        <p role="status" className="px-4 pb-1 text-meta leading-relaxed text-text-secondary">
          {notice}
        </p>
      )}

      <Composer
        draft={draft}
        onDraftChange={setDraft}
        onSubmit={() => void submit(draft, usePage)}
        busy={chat.busy}
        onCancel={chat.cancel}
        canSend={Boolean(draft.trim()) && Boolean(modelId)}
        usePage={usePage}
        onUsePageChange={setUsePage}
        canAttachImage={canAttachImage}
        pendingImage={pending}
        onAttachImage={() => void attachScreenshot()}
        onRemoveImage={() => setPending(null)}
        enterToSend={prefs.enterToSend}
      />
    </main>
  )
}
