// Composes the panel surfaces; pure helpers own the decisions.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, MotionConfig } from 'motion/react'
import type { Model } from '@shared/messaging/contracts'
import { advertisesVision, modelLabel } from '@shared/gateway/client'
import type { CatalogKind } from '@shared/capabilities'
import { usePairing } from './DesktopPairing'
import { OfflinePanel } from './OfflinePanel'
import { panelView } from './panel-gate'
import { SettingsScreen } from './SettingsScreen'
import { returningToLanguageSetting } from './languageReturn'
import { closePanel } from './closePanel'
import { ChatComposer } from './ChatComposer'
import { EmptyState, type Starter } from './EmptyState'
import { Header } from './Header'
import { navTargets, PanelNav, PanelNavContext, visibleView } from './PanelNav'
import { Mark } from '@/ui/Mark'
import { HistoryDrawer } from './HistoryDrawer'
import { Transcript } from './Transcript'
import { JumpToLatest } from './JumpToLatest'
import { useChat } from './useChat'
import { useGateway } from './useGateway'
import { useSiteAccess } from './useSiteAccess'
import { useNotice } from './useNotice'
import { useBrowserTasksAsk } from './useBrowserTasksAsk'
import { ChatBanner } from './ChatBanner'
import { UnderScreen } from './UnderScreen'
import { usePendingPrompt, usePendingPromptIntake } from './usePendingPrompt'
import { pendingBlock } from '@shared/shortcuts'
import { gatewayHost } from '@shared/gateway/endpoint'
import { DesktopAway } from './DesktopOffline'
import { usePanelRoute } from './usePanelRoute'
import { Overlay, type View } from './Overlay'
import { useSettingsOpener } from './useSettingsOpener'
import { usePrefs } from './usePrefs'
import { useSpeech } from './useSpeech'
import { useDesktopSettings } from './useDesktopSettings'
import { modeRequest, useSubmit } from './useSubmit'
import { useFollowBottom } from './useFollowBottom'
import { useSendQueued } from './useSendQueued'
import { promptFor } from './chat-state'
import type { ChatMode } from '@shared/messaging/port'

const pickerLabel = (m: Model) => `${modelLabel(m.id)}${advertisesVision(m) ? ' · vision' : ''}`

/** One motion setting for every panel surface: the reader's reduced-motion choice wins. */
function Motion({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}

export function Panel() {
  const { state, gate, refresh } = usePairing()
  const [prefs, setPrefs] = usePrefs()
  usePendingPromptIntake()
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 2000)
    return () => clearInterval(timer)
  }, [refresh])
  switch (panelView(gate)) {
    case 'shell':
      return (
        // Transparent: the panel's living background shows through; surfaces are the layers.
        <main aria-busy="true" className="relative flex h-full flex-col font-mono text-text">
          <header className="relative z-10 flex items-center gap-1 border-b border-border bg-background/55 px-2 py-2 backdrop-blur-md">
            <Mark size={18} />
            <span className="flex-1 px-1.5 text-h3 font-light text-text">Off Grid AI</span>
            <PanelNav />
          </header>
          {/* The composer's place, held while the desktop link is checked: no blank panel. */}
          <div aria-hidden="true" className="og-fade mt-auto px-2.5 pb-2.5">
            <div className="h-19 animate-pulse rounded-md border border-border-light bg-surface/50" />
          </div>
        </main>
      )
    case 'offline':
      return (
        <Motion>
          <OfflinePanel prefs={prefs} onPrefs={setPrefs} onRetry={() => void refresh()} />
        </Motion>
      )
    case 'setup':
      return (
        <Motion>
          <SettingsScreen
            setupOnly
            onBack={closePanel}
            prefs={prefs}
            onPrefs={setPrefs}
            chatCount={0}
          />
        </Motion>
      )
    case 'chat':
      return (
        <Motion>
          <ChatPanel tasksWanted={state?.features?.browserTasks === true} />
        </Motion>
      )
  }
}

/** `tasksWanted`: the desktop runs its web tasks in this browser (Tasks > Web Use > Browser). */
function ChatPanel(props: { tasksWanted: boolean }) {
  const [historyOpen, setHistoryOpen] = useState(false)
  // The header lifts off the transcript once it scrolls under it.
  const [scrolled, setScrolled] = useState(false)
  const [composerMode, setComposerMode] = useState<ChatMode>('chat') // Edit and Resend go in it too
  const [shownView, setView] = useState<View>(() =>
    returningToLanguageSetting() ? 'settings' : 'chat'
  )
  const [modelsTab, setModelsTab] = useState<CatalogKind>('text')
  // The screen a page asked for (vault search, Scribe's review); `at` remounts it for a new note.
  const route = usePanelRoute(useCallback((next) => setView(next.view), []))
  const [writingAt, setWritingAt] = useState(0)
  const settings = useSettingsOpener(() => setView('settings'))
  const [prefs, setPrefs] = usePrefs()
  const { vault: vaultOn, scribe: scribeOn } = prefs.features
  const view = visibleView(shownView, prefs.features)
  const gateway = useGateway(prefs.desktopAddress)
  const access = useSiteAccess()
  const [notice, setNotice] = useNotice(access)
  const tasksAsk = useBrowserTasksAsk(props.tasksWanted, access)
  const chat = useChat(
    useCallback(
      (message) => {
        setHistoryOpen(false)
        setNotice(message)
      },
      [setNotice]
    )
  )
  const voice = useDesktopSettings('voice')
  const speech = useSpeech(voice.value)
  const submit = useSubmit(chat, gateway.modelId, setNotice)
  // Follow the stream while at the bottom; opening a chat or sending a message rejoins it.
  const asked = chat.messages.filter((m) => m.role === 'user').length
  const follow = useFollowBottom(chat.messages, `${chat.chatId ?? ''}:${asked}`)

  useEffect(() => {
    if (speech.error) {
      setNotice(speech.error)
    }
  }, [speech.error, setNotice])

  useSendQueued(chat, gateway, (text) => submit({ text, ...modeRequest(composerMode) }))
  // Stop means stop: what is queued waits for the next send.
  const stopTurn = () => {
    chat.queueSignal('stop')
    chat.cancel()
  }

  const startNew = useCallback(() => {
    chat.newChat()
    speech.stop()
    setNotice(null)
    setHistoryOpen(false)
  }, [chat, speech, setNotice])

  const onStarter = useCallback(
    (starter: Starter) => submit({ text: starter.prompt, withPage: starter.usesPage }),
    [submit]
  )

  const openModels = (kind: CatalogKind = 'text') => {
    setModelsTab(kind)
    setView('models')
  }
  const link = { link: gateway.state, hasModel: Boolean(gateway.modelId), busy: chat.busy }
  const pending = usePendingPrompt(
    pendingBlock(link),
    useCallback((p) => void submit({ text: p.text, withPage: p.withPage }), [submit]),
    { models: () => openModels(), retry: gateway.refresh }
  )
  const away = gateway.failure === 'gateway-unreachable' && chat.messages.length === 0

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
              onManage: () => openModels()
            }
          : null
      }
      onOpenHistory={() => setHistoryOpen(true)}
      onNewChat={startNew}
      canStartNew={chat.messages.length > 0}
      raised={scrolled}
      connection={gateway.failure === 'no-model-active' ? 'up' : gateway.state}
      onChooseModel={() => openModels()}
    />
  )

  return (
    <PanelNavContext.Provider
      value={navTargets({
        current: view,
        openModels: () => openModels(),
        openSettings: () => settings.open(),
        // From the nav, the screen starts from the focused field, not an older page's note.
        openWriting: scribeOn ? () => (setWritingAt(Date.now()), setView('writing')) : undefined,
        openVault: vaultOn ? () => setView('vault') : undefined
      })}
    >
      <main className="relative flex h-full flex-col font-mono text-text">
        {/* A secondary screen covers the chat and carries its own nav (PanelNav). */}
        {view === 'chat' && chatHeader()}
        <Overlay
          view={view}
          onBack={() => setView('chat')}
          route={route}
          writingAt={writingAt}
          settingsAt={settings.at}
          modelsTab={modelsTab}
          onModelsChanged={gateway.refresh}
          prefs={prefs}
          onPrefs={setPrefs}
          chat={chat}
        />

        <AnimatePresence>
          {historyOpen && (
            <HistoryDrawer
              key="history"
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
              vaultOff={!vaultOn}
            />
          )}
        </AnimatePresence>

        <UnderScreen covered={view !== 'chat'}>
          <div
            data-scroll-area
            ref={follow.area}
            onScroll={(e) => {
              follow.onScroll()
              setScrolled(e.currentTarget.scrollTop > 4)
            }}
            aria-busy={chat.busy}
            className="flex-1 overflow-y-auto px-3 py-3"
          >
            {away && (
              <DesktopAway
                host={gatewayHost(prefs.desktopAddress)}
                onRetry={gateway.refresh}
                onSettings={() => settings.open('desktop')}
              />
            )}
            {chat.messages.length === 0 ? (
              !away && (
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
                onAskAgain={(from, text) =>
                  void submit({ text, from, ...modeRequest(rerunMode()) })
                }
                speechFor={(message, key) =>
                  // Desktop's Voice tab decides whether answers can be read aloud.
                  gateway.features.speech && voice.value?.ttsEnabled !== false
                    ? {
                        speaking: speech.speaking === key,
                        toggle: () => speech.toggle(key, message.content)
                      }
                    : undefined
                }
              />
            )}
            <div ref={follow.end} />
            <JumpToLatest show={follow.away && chat.messages.length > 0} onJump={follow.toLatest} />
          </div>

          <ChatBanner
            chat={chat}
            notice={notice}
            onDismiss={() => setNotice(null)}
            gateway={gateway}
            pending={pending}
            awayShown={away}
            ask={tasksAsk}
            onOpenModels={openModels}
          />

          <ChatComposer
            busy={chat.busy}
            {...(chat.suggestion ? { suggestion: chat.suggestion } : {})}
            onCancel={chat.cancel}
            onStop={stopTurn}
            canSend={Boolean(gateway.modelId)}
            features={gateway.features}
            onOpenModels={openModels}
            enterToSend={prefs.enterToSend}
            onModeChange={setComposerMode}
            switches={prefs.features}
            queue={chat.queue}
            onQueue={chat.enqueue}
            onUnqueue={chat.unqueue}
            onSendQueuedNow={chat.sendQueuedNow}
            onNotice={setNotice}
            submit={submit}
          />
        </UnderScreen>
      </main>
    </PanelNavContext.Provider>
  )
}
