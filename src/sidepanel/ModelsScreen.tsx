// Models: switch the desktop's model for each kind without leaving the browser. A consumer,
// like Off Grid AI Mobile: it lists what the desktop already has (installed, or served by a
// connected remote server) and asks it to switch. Downloading and deleting stay in the
// desktop's own Models screen.
//
// Which cards show, in what order, and which is active is shared/gateway/model-cards.ts
// (tested). This file renders them.

import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { ArrowClockwise, CheckCircle, Cube } from '@phosphor-icons/react'
import { IconButton } from './IconButton'
import { OpenDesktopLink } from './OpenDesktopLink'
import { AnimatePresence, motion } from 'motion/react'
import type {
  ActionResult,
  TaskRoleResult,
  CatalogKind,
  InventoryResult,
  ModelInventory
} from '@shared/messaging/contracts'
import { KIND_LABEL, MODEL_TABS } from '@shared/capabilities'
import { formatBytes } from '@shared/gateway/models'
import { modelCards, type ModelCard } from '@shared/gateway/model-cards'
import { rpc } from './rpc'
import { PillTabs, Screen, Spinner, TabPanel } from './ui'
import { BASE, EASE, Pill, StatusLine, TAP, useArrive } from './alive-controls'
import { ICON_ACTION, SWAP } from './chat-motion'
import { CardsSkeleton, EmptyNote, SearchField, StickyBar, Working } from './alive-states'
import { useDesktopSettings } from './useDesktopSettings'
import { TaskLineups } from './TaskLineups'
import type { TaskLineup, TaskRoleSlot } from '@shared/gateway/task-roles'

const TABS = MODEL_TABS.map((id) => ({ id, label: KIND_LABEL[id] }))

export function ModelsScreen(props: {
  readonly onBack: () => void
  readonly onChanged: () => void
  readonly initialTab?: CatalogKind
}) {
  const taskSettings = useDesktopSettings('tasks')
  const [tab, setTab] = useState<CatalogKind>(props.initialTab ?? 'text')
  const [query, setQuery] = useState('')
  const tabsId = useId()
  const [inventory, setInventory] = useState<ModelInventory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<ModelInventory | null> => {
    const result = await rpc<InventoryResult>({ type: 'models.inventory' })
    if (result?.ok) {
      setInventory(result.value)
      setError(null)
      return result.value
    }
    setError(result?.error.message ?? 'Off Grid AI Desktop is not reachable.')
    return null
  }, [])

  useEffect(() => {
    void refresh()
    // Back from the desktop (a model downloaded there, the app started): the list is current.
    const reread = () => void refresh()
    window.addEventListener('focus', reread)
    return () => window.removeEventListener('focus', reread)
  }, [refresh])

  // Switch, then read the desktop back: the switch counts only once it reports it.
  const use = useCallback(
    async (card: ModelCard) => {
      setBusy(card.id)
      const result = await rpc<ActionResult>({ type: 'models.activate', id: card.id, kind: tab })
      const after = result?.ok ? await refresh() : null
      setBusy(null)
      if (!result?.ok) {
        setError(result?.error.message ?? 'The request failed.')
        return
      }
      if (
        after &&
        !after.modelsByTab?.[tab]?.some((choice) => choice.id === card.id && choice.active)
      ) {
        setError('Off Grid AI Desktop did not confirm the switch.')
        return
      }
      props.onChanged()
    },
    [refresh, props, tab]
  )

  // Give a model a role in a task, through the desktop's one role setter, then read it back.
  const chooseRole = useCallback(
    async (lineup: TaskLineup, slot: TaskRoleSlot, modelId: string) => {
      if (modelId === slot.modelId || slot.role === 'reasoner') {
        return
      }
      setBusy(modelId)
      const result = await rpc<TaskRoleResult>({
        type: 'models.taskRole',
        task: lineup.task,
        role: slot.role === 'decision' ? 'decision' : 'grounding',
        id: modelId
      })
      await refresh()
      setBusy(null)
      if (!result?.ok) {
        // The desktop's own reason, e.g. that the model cannot fill this role.
        setError(result?.error ?? 'Could not reach Off Grid AI Desktop.')
        return
      }
      props.onChanged()
    },
    [refresh, props]
  )

  const cards = useMemo(
    () => (inventory ? modelCards(inventory, tab, query) : []),
    [inventory, tab, query]
  )

  return (
    <Screen title="Models" onBack={props.onBack}>
      <StickyBar className="flex flex-col gap-2 px-3 py-2">
        <PillTabs label="Model kind" idBase={tabsId} tabs={TABS} value={tab} onChange={setTab} />
        <SearchField label="Search models" value={query} onChange={setQuery} />
        {error && (
          <div className="flex items-center justify-between gap-2">
            <StatusLine text={error} className="text-meta text-text-secondary" />
            <IconButton label="Try again" onClick={() => void refresh()}>
              <ArrowClockwise size={16} />
            </IconButton>
          </div>
        )}
      </StickyBar>
      <TabPanel idBase={tabsId} value={tab}>
        {tab === 'computer_use' && inventory?.taskRoles && (
          <TaskLineups
            view={inventory.taskRoles}
            settings={taskSettings.value}
            busy={busy !== null}
            onChoose={(lineup, slot, id) => void chooseRole(lineup, slot, id)}
          />
        )}
        {/* One surface, one hairline between models: a thin row each. */}
        <ul
          className={
            cards.length > 0
              ? 'm-3 divide-y divide-border/70 overflow-hidden rounded-md border border-border bg-surface/40 backdrop-blur-sm'
              : 'flex flex-col gap-2 p-3'
          }
        >
          {inventory === null && !error && (
            <li aria-busy="true" className="flex flex-col gap-2">
              <Working className="">Loading models</Working>
              <CardsSkeleton />
            </li>
          )}
          {inventory && cards.length === 0 && (
            <li>
              <EmptyNote icon={<Cube size={16} />}>
                {query
                  ? `No ${KIND_LABEL[tab]} models match.`
                  : `No ${KIND_LABEL[tab]} models in Off Grid AI Desktop yet. Download one in its Models screen.`}
              </EmptyNote>
              {!query && <OpenDesktopLink className="mx-auto" />}
            </li>
          )}
          <AnimatePresence initial={false}>
            {cards.map((card, index) => (
              <Card
                key={card.id}
                index={index}
                card={card}
                role={tab === 'computer_use' ? inventory?.taskRoles?.badges[card.id] : undefined}
                busy={busy === card.id}
                onUse={() => void use(card)}
              />
            ))}
          </AnimatePresence>
        </ul>
      </TabPanel>
    </Screen>
  )
}

const ACTIVE_SPRING = { type: 'spring', stiffness: 420, damping: 28 } as const

function Card(props: {
  card: ModelCard
  /** Its place in the list, for the staggered arrival. */
  index: number
  /** The role this task model plays, from the desktop: several are active at once. */
  role?: string | undefined
  busy: boolean
  onUse: () => void
}) {
  const { card } = props
  const arrive = useArrive()
  const meta = [
    card.remote ? 'Remote' : card.org,
    card.params,
    card.sizeBytes ? formatBytes(card.sizeBytes) : null,
    card.reason
  ]
    .filter(Boolean)
    .join(' · ')
  const active = card.state === 'active'
  // Two badges beside the name; the rest are counted, and named on hover.
  const shownTags = card.tags.slice(0, 2)
  const moreTags = card.tags.slice(2)
  const useLabel = props.busy ? 'Switching' : 'Use'
  return (
    <motion.li
      layout="position"
      aria-label={card.name}
      {...arrive(props.index)}
      exit={{
        opacity: 0,
        scale: 0.98,
        filter: 'blur(4px)',
        transition: { duration: 0.2, ease: EASE }
      }}
      className={`group flex items-center gap-2 px-3 py-2 transition-[background-color,box-shadow] duration-500 ${
        active
          ? 'bg-primary/[0.06] shadow-[inset_2px_0_0_rgb(var(--og-rgb-primary)/0.9)]'
          : 'hover:bg-surface/60'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-h3 text-text">{card.name}</span>
          {shownTags.map((tag) => (
            <span
              key={tag}
              className="shrink-0 rounded-full border border-border-light px-1.5 text-label text-text-muted transition-colors duration-300 group-hover:border-text-disabled group-hover:text-text-secondary"
            >
              {tag}
            </span>
          ))}
          {moreTags.length > 0 && (
            <span title={moreTags.join(', ')} className="shrink-0 text-label text-text-muted">
              +{moreTags.length}
            </span>
          )}
        </div>
        {meta && (
          <div title={meta} className="truncate text-meta text-text-muted">
            {meta}
          </div>
        )}
      </div>
      <div className="shrink-0 text-meta">
        <AnimatePresence mode="popLayout" initial={false}>
          {active ? (
            <motion.span
              key="active"
              initial={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              transition={ACTIVE_SPRING}
              className="inline-flex origin-right"
            >
              <Pill tone="on" label={props.role ?? 'Active'} />
            </motion.span>
          ) : (
            <motion.button
              key="use"
              type="button"
              aria-label={useLabel}
              title={useLabel}
              disabled={props.busy || card.disabled}
              onClick={props.onUse}
              {...(props.busy || card.disabled ? {} : { whileTap: TAP })}
              exit={{ opacity: 0, transition: { duration: BASE / 2 } }}
              aria-busy={props.busy || undefined}
              className={`${ICON_ACTION} enabled:hover:text-primary enabled:hover:shadow-[0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.8)]`}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={props.busy ? 'busy' : 'use'} className="grid" {...SWAP}>
                  {props.busy ? <Spinner /> : <CheckCircle size={16} aria-hidden="true" />}
                </motion.span>
              </AnimatePresence>
              {/* The word stays in the row's text for anyone reading it as text. */}
              <span className="sr-only">{useLabel}</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  )
}
