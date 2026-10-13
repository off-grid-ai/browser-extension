// Models: switch the desktop's model for each kind without leaving the browser. A consumer,
// like Off Grid AI Mobile: it lists what the desktop already has (installed, or served by a
// connected remote server) and asks it to switch. Downloading and deleting stay in the
// desktop's own Models screen.
//
// Which cards show, in what order, and which is active is shared/gateway/model-cards.ts
// (tested). This file renders them.

import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Cube } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { TextMorph } from '@offgrid/operator-ui/operator/motion/text-morph'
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
import { PillTabs, Screen, TabPanel } from './ui'
import { BASE, EASE, Pill, StatusLine, TAP, useArrive } from './alive-controls'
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
        <StatusLine text={error} className="text-meta text-text-secondary" />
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
        <ul className="flex flex-col gap-2 p-3">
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
    card.sizeBytes ? formatBytes(card.sizeBytes) : null
  ]
    .filter(Boolean)
    .join(' · ')
  const active = card.state === 'active'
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
      className={`group rounded-md border p-3 backdrop-blur-sm transition-[border-color,background-color,box-shadow] duration-500 ${
        active
          ? 'border-primary/50 bg-primary/5 shadow-[0_0_28px_-14px_rgb(var(--og-rgb-primary)/0.9)]'
          : 'border-border bg-surface/40 hover:border-border-light hover:bg-surface/60 hover:shadow-[0_12px_30px_-22px_rgb(var(--og-rgb-primary)/0.7)]'
      }`}
    >
      <div className="truncate text-h3 text-text">{card.name}</div>
      {meta && <div className="text-meta text-text-muted">{meta}</div>}
      {card.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-border-light px-1.5 text-label uppercase tracking-wider text-text-muted transition-colors duration-300 group-hover:border-text-disabled group-hover:text-text-secondary"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
      {card.reason && <p className="text-meta text-text-muted">{card.reason}</p>}
      <div className="mt-2.5 text-meta">
        <AnimatePresence mode="popLayout" initial={false}>
          {active ? (
            <motion.span
              key="active"
              initial={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              transition={ACTIVE_SPRING}
              className="inline-flex origin-left"
            >
              <Pill tone="on" label={props.role ?? 'Active'} />
            </motion.span>
          ) : (
            <motion.button
              key="use"
              type="button"
              disabled={props.busy || card.disabled}
              onClick={props.onUse}
              {...(props.busy || card.disabled ? {} : { whileTap: TAP })}
              exit={{ opacity: 0, transition: { duration: BASE / 2 } }}
              aria-busy={props.busy || undefined}
              className="rounded-md border border-border-light px-2.5 py-1 uppercase tracking-wider text-text-secondary transition-[border-color,color,box-shadow] duration-300 enabled:hover:border-primary enabled:hover:text-primary enabled:hover:shadow-[0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.8)] disabled:opacity-60"
            >
              <TextMorph as="span">{props.busy ? 'Switching' : 'Use'}</TextMorph>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  )
}
