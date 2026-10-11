// Composes the panel surfaces; pure helpers own the decisions.

import { ArrowDown } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Model } from '@shared/messaging/contracts'
import { advertisesVision, modelLabel } from '@shared/gateway/client'
import type { CatalogKind } from '@shared/capabilities'
import { usePairing } from './DesktopPairing'
import { panelView } from './panel-gate'
import { SettingsScreen } from './SettingsScreen'
import { closePanel } from './closePanel'
import { ChatComposer } from './ChatComposer'
import { EmptyState, type Starter } from './EmptyState'
import { Header } from './Header'
import { PanelNav, PanelNavContext } from './PanelNav'
import { Mark } from '@/ui/Mark'
import { HistoryDrawer } from './HistoryDrawer'
import { Transcript } from './Transcript'
import { useChat, type Message } from './useChat'
import { useGateway } from './useGateway'
import { useSiteAccess } from './useSiteAccess'
import { useNotice } from './useNotice'
import { Banner } from './Banner'
import { usePendingPrompt } from './usePendingPrompt'
import { usePanelRoute } from './usePanelRoute'
import { Overlay, type View } from './Overlay'
import { usePrefs } from './usePrefs'
import { useSpeech } from './useSpeech'
import { modeRequest, useSubmit } from './useSubmit'
import { useFollowBottom } from './useFollowBottom'
import { promptFor } from './chat-state'
import type { ChatMode } from '@shared/messaging/port'

const pickerLabel = (m: Model) => `${modelLabel(m.id)}${advertisesVision(m) ? ' · vision' : ''}`

export function Panel() {
  const { gate, refresh } = usePairing()
  const [prefs, setPrefs] = usePrefs()
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 2000)
    return () => clearInterval(timer)
  }, [refresh])
  switch (panelView(gate)) {
    case 'shell':
      return (
        <main className="relative flex h-full flex-col bg-background font-mono text-text">
          <header className="flex items-center gap-1 border-b border-border px-2 py-2">
            <Mark size={18} />
            <span className="flex-1 px-1.5 text-h3 font-light text-text">Off Grid AI</span>
            <PanelNav />
          </header>
        </main>
      )
    case 'setup':
      return (
        <SettingsScreen
          setupOnly
          onBack={closePanel}
          prefs={prefs}
          onPrefs={setPrefs}
          chatCount={0}
        />
      )
    case 'chat':
      return <ChatPanel />
  }
}

function ChatPanel() {
  const [historyOpen, setHistoryOpen] = useState(false)
  // The composer's mode chip: Edit and Resend are sent in it, as a new message would be.
  const [composerMode, setComposerMode] = useState<ChatMode>('chat')
  const [view, setView] = useState<View>('chat')
  const [modelsTab, setModelsTab] = useState<CatalogKind>('text')
  // The vault search the in-field menu asked for; `at` remounts the vault for a new one.
  const vaultSearch = usePanelRoute(useCallback(() => setView('vault'), []))
  const [prefs, setPrefs] = usePrefs()
  const gateway = useGateway(prefs.desktopAddress)
  const access = useSiteAccess()
  const [notice, setNotice] = useNotice(access)
  const chat = useChat()
  const speech = useSpeech(prefs)
  const submit = useSubmit(chat, gateway.modelId, setNotice)
  // Follow the stream while at the bottom; opening a chat or sending a message rejoins it.
  const asked = chat.messages.filter((m) => m.role === 'user').length
  const follow = useFollowBottom(chat.messages, `${chat.chatId ?? ''}:${asked}`)

  useEffect(() => {
    if (speech.error) {
      setNotice(speech.error)
    }
  }, [speech.error, setNotice])

  useAutoRead(chat, prefs.autoRead, speech.toggle)
  const holdQueue = useSendQueued(chat, Boolean(gateway.modelId), (text) =>
    submit({ text, ...modeRequest(composerMode) })
  )
  // Stop means stop: what is queued waits for the next send.
  const stopTurn = () => {
    holdQueue()
    chat.cancel()
  }

  const startNew = useCallback(() => {
    chat.newChat()
    speech.stop()
    setNotice(null)
    setHistoryOpen(false)
  }, [chat, speech, setNotice])

  const onStarter = useCallback(
    (starter: Starter) => void submit({ text: starter.prompt, withPage: starter.usesPage }),
    [submit]
  )

  usePendingPrompt(
    Boolean(gateway.modelId) && !chat.busy,
    useCallback((p) => void submit({ text: p.text, withPage: p.withPage }), [submit])
  )

  const runtimeModel = gateway.models.find((m) => m.id === gateway.modelId)
  const currentLabel = runtimeModel ? pickerLabel(runtimeModel) : gateway.modelId

  /** Re-runs go in the composer's mode, as in the desktop; an image answer stays an image. */
  const rerunMode = (answer?: number): ChatMode =>
    answer !== undefined && chat.messages[answer]?.image ? 'image' : composerMode

  const chatHeader = () => (
    <Header
      model={
        gateway.modelId
          ? {
              label: currentLabel,
              choices: gateway.choices,
              switching: gateway.switching,
              onPick: (id) =>
                void gateway.switchTo(id).then((problem) => problem && setNotice(problem)),
              onManage: () => {
                setModelsTab('text')
                setView('models')
              }
            }
          : null
      }
      onOpenHistory={() => setHistoryOpen(true)}
      onNewChat={startNew}
      canStartNew={chat.messages.length > 0}
    />
  )

  return (
    <PanelNavContext.Provider
      value={{
        current: view,
        openModels: () => {
          setModelsTab('text')
          setView('models')
        },
        openVault: () => setView('vault'),
        openSettings: () => setView('settings')
      }}
    >
      <main className="relative flex h-full flex-col bg-background font-mono text-text">
        {/* A secondary screen covers the chat and carries its own nav (PanelNav). */}
        {view === 'chat' && chatHeader()}
        <Overlay
          view={view}
          onBack={() => setView('chat')}
          vaultSearch={vaultSearch}
          modelsTab={modelsTab}
          onModelsChanged={gateway.refresh}
          prefs={prefs}
          onPrefs={setPrefs}
          chat={chat}
        />

        {historyOpen && (
          <HistoryDrawer
            library={chat.library}
            activeId={chat.chatId}
            origins={chat.origins}
            onOpen={(id) => {
              chat.openChat(id)
              speech.stop()
              setNotice(null)
              setHistoryOpen(false)
            }}
            onDelete={chat.deleteChat}
            onRename={chat.renameChat}
            onNewChat={startNew}
            onClose={() => setHistoryOpen(false)}
            onNavigate={(next) => {
              setHistoryOpen(false)
              setView(next)
            }}
          />
        )}

        <div
          data-scroll-area
          ref={follow.area}
          onScroll={follow.onScroll}
          className="flex-1 overflow-y-auto px-3 py-3"
        >
          {chat.messages.length === 0 ? (
            gateway.state !== 'down' && (
              <EmptyState disabled={!gateway.modelId} onStarter={onStarter} access={access} />
            )
          ) : (
            <Transcript
              messages={chat.messages}
              onStop={stopTurn}
              onTaskControl={chat.controlTask}
              onTaskGuide={chat.guideTask}
              showDetails={prefs.showGenerationDetails}
              busy={chat.busy}
              chatKey={chat.chatId ?? ''}
              onRegenerate={(answer) =>
                void submit({
                  text: promptFor(chat, answer) ?? '',
                  regenerate: answer,
                  ...modeRequest(rerunMode(answer))
                })
              }
              onVersion={chat.showVersion}
              onAskAgain={(from, text) => void submit({ text, from, ...modeRequest(rerunMode()) })}
              speechFor={(message, key) =>
                gateway.features.speech
                  ? {
                      speaking: speech.speaking === key,
                      toggle: () => speech.toggle(key, message.content)
                    }
                  : undefined
              }
            />
          )}
          <div ref={follow.end} />
          {follow.away && chat.messages.length > 0 && (
            <div className="pointer-events-none sticky bottom-1 flex justify-center">
              <button
                type="button"
                aria-label="Scroll to latest message"
                title="Scroll to latest message"
                onClick={follow.toLatest}
                className="pointer-events-auto rounded-full border border-border-light bg-surface p-1.5 text-text-muted hover:text-text"
              >
                <ArrowDown size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Rendered whenever there is a notice, including before the first message. */}
        {notice ? (
          <Banner notice={notice} onDismiss={() => setNotice(null)} />
        ) : (
          gateway.problem && (
            <Banner notice={{ text: gateway.problem }} onDismiss={gateway.refresh} />
          )
        )}

        <ChatComposer
          busy={chat.busy}
          {...(chat.suggestion ? { suggestion: chat.suggestion } : {})}
          onCancel={chat.cancel}
          onStop={stopTurn}
          canSend={Boolean(gateway.modelId)}
          features={gateway.features}
          onOpenModels={(kind) => {
            setModelsTab(kind)
            setView('models')
          }}
          enterToSend={prefs.enterToSend}
          onModeChange={setComposerMode}
          queue={chat.queue}
          onQueue={chat.enqueue}
          onUnqueue={chat.unqueue}
          onSendQueuedNow={chat.sendQueuedNow}
          onNotice={setNotice}
          submit={submit}
        />
      </main>
    </PanelNavContext.Provider>
  )
}

/**
 * Once the reply ends, what was queued goes: a message sent now on its own, else everything
 * together (composer-keys.ts nextToSend). One send at a time: the next waits for this reply.
 */
function useSendQueued(
  chat: {
    busy: boolean
    queue: readonly unknown[]
    takeNext: () => string | null
    enqueue: (text: string) => void
  },
  ready: boolean,
  send: (text: string) => Promise<boolean>
) {
  const sending = useRef(false)
  // Stop, or a send that failed, holds the queue until the next reply starts: no loop of retries.
  const held = useRef(false)
  const sendRef = useRef(send)
  sendRef.current = send
  const { busy, queue, takeNext, enqueue } = chat
  useEffect(() => {
    if (busy) {
      held.current = false
    }
    if (busy || held.current || !ready || sending.current || queue.length === 0) {
      return
    }
    const text = takeNext()
    if (text) {
      sending.current = true
      void sendRef
        .current(text)
        // Not sent (the page needs access, say): it stays queued rather than lost.
        .then((sent) => {
          if (!sent) {
            held.current = true
            enqueue(text)
          }
        })
        .finally(() => (sending.current = false))
    }
  }, [busy, ready, queue, takeNext, enqueue])
  return useCallback(() => {
    held.current = true
  }, [])
}

/** Speak each answer as it finishes, when the user turned that on. */
function useAutoRead(
  chat: { busy: boolean; messages: readonly Message[]; chatId: string | null },
  enabled: boolean,
  speak: (key: string, text: string) => void
) {
  const wasBusy = useRef(false)
  useEffect(() => {
    const last = chat.messages.at(-1)
    if (enabled && wasBusy.current && !chat.busy && last?.role === 'assistant' && last.content) {
      speak(`${chat.chatId ?? ''}:${chat.messages.length - 1}`, last.content)
    }
    wasBusy.current = chat.busy
  }, [chat.busy, chat.messages, chat.chatId, enabled, speak])
}
