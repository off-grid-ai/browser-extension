// The chat panel.
//
// Renders immediately and resolves the gateway underneath (CLAUDE.md "Design"). Everything
// it decides is delegated: transcript folding to chat-state.ts, the library to
// shared/chat/library.ts, request shaping to shared/chat/prompt.ts, model capability to
// shared/gateway/client.ts. This file only composes the surfaces.

import { useCallback, useEffect, useRef, useState } from 'react'
import { SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react'
import type { Model } from '@shared/messaging/contracts'
import { advertisesVision, modelLabel } from '@shared/gateway/client'
import type { CatalogKind } from '@shared/capabilities'
import { ChatComposer } from './ChatComposer'
import { EmptyState, type Starter } from './EmptyState'
import { Header } from './Header'
import { PanelNavContext } from './PanelNav'
import { HistoryDrawer } from './HistoryDrawer'
import { IconButton } from './IconButton'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import { Transcript } from './Transcript'
import { VaultScreen } from './vault/VaultScreen'
import { useChat, type Message } from './useChat'
import { useGateway } from './useGateway'
import { useSiteAccess } from './useSiteAccess'
import { useNotice } from './useNotice'
import { Banner } from './Banner'
import { usePendingPrompt } from './usePendingPrompt'
import { usePrefs } from './usePrefs'
import type { Prefs } from '@shared/prefs/prefs'
import { useSpeech } from './useSpeech'
import { useSubmit } from './useSubmit'
import { Spinner } from './ui'

const pickerLabel = (m: Model) => `${modelLabel(m.id)}${advertisesVision(m) ? ' · vision' : ''}`

type View = 'chat' | 'models' | 'settings' | 'vault'

export function Panel() {
  const [historyOpen, setHistoryOpen] = useState(false)
  const [view, setView] = useState<View>('chat')
  const [modelsTab, setModelsTab] = useState<CatalogKind>('text')
  const [prefs, setPrefs] = usePrefs()
  const gateway = useGateway()
  const access = useSiteAccess()
  const [notice, setNotice] = useNotice(access)
  const chat = useChat()
  const speech = useSpeech(prefs)
  const submit = useSubmit(chat, gateway.modelId, setNotice)
  const endRef = useRef<HTMLDivElement>(null)

  // Follow the stream, and jump to the end when a chat is opened.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [chat.messages, chat.chatId])

  useEffect(() => {
    if (speech.error) {
      setNotice(speech.error)
    }
  }, [speech.error, setNotice])

  useAutoRead(chat, prefs.autoRead, speech.toggle)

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

  const lastAnswer = chat.messages.at(-1)
  const regenerateMode = lastAnswer?.image ? 'image' : lastAnswer?.steps?.length ? 'agent' : null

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
            gateway.state !== 'down' && (
              <EmptyState disabled={!gateway.modelId} onStarter={onStarter} access={access} />
            )
          ) : (
            <Transcript
              messages={chat.messages}
              busy={chat.busy}
              chatKey={chat.chatId ?? ''}
              onRegenerate={() =>
                chat.regenerate({
                  model: gateway.modelId,
                  ...(regenerateMode ? { mode: regenerateMode } : {})
                })
              }
              renderActions={(message, key) =>
                message.content &&
                gateway.features.speech && (
                  <SpeakButton
                    speaking={speech.speaking === key}
                    loading={speech.loading && speech.speaking === key}
                    onClick={() => speech.toggle(key, message.content)}
                  />
                )
              }
            />
          )}
          <div ref={endRef} />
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
          onCancel={chat.cancel}
          canSend={Boolean(gateway.modelId)}
          features={gateway.features}
          onOpenModels={(kind) => {
            setModelsTab(kind)
            setView('models')
          }}
          enterToSend={prefs.enterToSend}
          onNotice={setNotice}
          submit={submit}
        />
      </main>
    </PanelNavContext.Provider>
  )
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

function SpeakButton(props: { speaking: boolean; loading: boolean; onClick: () => void }) {
  if (props.loading) {
    return (
      <span className="grid h-8 w-8 place-items-center">
        <Spinner />
      </span>
    )
  }
  return (
    <IconButton label={props.speaking ? 'Stop reading' : 'Read aloud'} onClick={props.onClick}>
      {props.speaking ? <SpeakerSlash size={15} /> : <SpeakerHigh size={15} />}
    </IconButton>
  )
}

/** The full-panel screens over the chat: vault, models, settings. */
function Overlay(props: {
  view: View
  onBack: () => void
  modelsTab: CatalogKind
  onModelsChanged: () => void
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
  chat: { library: { chats: readonly unknown[] }; deleteAllChats: () => void }
}) {
  switch (props.view) {
    case 'vault':
      return <VaultScreen onBack={props.onBack} />
    case 'models':
      return (
        <ModelsScreen
          initialTab={props.modelsTab}
          onBack={props.onBack}
          onChanged={props.onModelsChanged}
        />
      )
    case 'settings':
      return (
        <SettingsScreen
          onBack={props.onBack}
          prefs={props.prefs}
          onPrefs={props.onPrefs}
          chatCount={props.chat.library.chats.length}
          onDeleteAllChats={props.chat.deleteAllChats}
        />
      )
    default:
      return null
  }
}
