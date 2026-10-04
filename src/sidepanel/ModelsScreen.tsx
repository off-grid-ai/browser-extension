// Models: browse, download, switch and delete the desktop's models without leaving the
// browser. Same tabs, card order and states as Off Grid AI Desktop's Models screen; the
// desktop does the work, this screen drives it over the gateway.
//
// Card derivation, sizes and progress text are shared/gateway/models.ts (tested). This file
// renders them and polls download progress.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle, DownloadSimple, MagnifyingGlass, Trash } from '@phosphor-icons/react'
import type {
  ActionResult,
  CatalogKind,
  DownloadProgress,
  InventoryResult,
  ModelInventory,
  ProgressResult
} from '@shared/messaging/contracts'
import { KIND_LABEL, MODEL_TABS } from '@shared/capabilities'
import { formatBytes, modelCards, progressLine, type ModelCard } from '@shared/gateway/models'
import { rpc } from './rpc'
import { PillTabs, Screen, Spinner } from './ui'

const TABS = MODEL_TABS.map((id) => ({ id, label: KIND_LABEL[id] }))
const POLL_MS = 1000

const isInFlight = (p: DownloadProgress) => p.status === 'queued' || p.status === 'downloading'

export function ModelsScreen(props: {
  readonly onBack: () => void
  readonly onChanged: () => void
  readonly initialTab?: CatalogKind
}) {
  const [tab, setTab] = useState<CatalogKind>(props.initialTab ?? 'text')
  const [query, setQuery] = useState('')
  const [inventory, setInventory] = useState<ModelInventory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({})

  const refresh = useCallback(async () => {
    const result = await rpc<InventoryResult>({ type: 'models.inventory' })
    if (result?.ok) {
      setInventory(result.value)
      setError(null)
    } else {
      setError(result?.error.message ?? 'Off Grid AI Desktop is not reachable.')
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Poll every download in flight; refresh the inventory when one lands. The interval reads
  // the latest map through a ref, so it is set up once per "anything downloading" period.
  const downloadsRef = useRef(downloads)
  downloadsRef.current = downloads
  const polling = Object.values(downloads).some(isInFlight)
  useEffect(() => {
    if (!polling) {
      return undefined
    }
    const timer = setInterval(() => {
      for (const [id, p] of Object.entries(downloadsRef.current)) {
        if (isInFlight(p)) {
          void poll(id)
        }
      }
    }, POLL_MS)
    const poll = async (id: string) => {
      const r = await rpc<ProgressResult>({ type: 'models.progress', id })
      if (r?.ok && r.value.status !== 'idle') {
        setDownloads((d) => ({ ...d, [id]: r.value }))
        if (r.value.status === 'completed') {
          void refresh()
        }
      }
    }
    return () => clearInterval(timer)
  }, [polling, refresh])

  const act = useCallback(
    async (id: string, request: Parameters<typeof rpc>[0]) => {
      setBusy(id)
      const result = await rpc<ActionResult>(request)
      setBusy(null)
      if (!result?.ok) {
        setError(result?.error.message ?? 'The request failed.')
        return
      }
      await refresh()
      props.onChanged()
    },
    [refresh, props]
  )

  const cards = useMemo(
    () => (inventory ? modelCards(inventory, tab, query) : []),
    [inventory, tab, query]
  )

  const handlers: CardHandlers = {
    download: (id) => {
      setDownloads((d) => ({ ...d, [id]: { status: 'queued', percent: 0 } }))
      void rpc<ActionResult>({ type: 'models.pull', id }).then((r) => {
        if (!r?.ok) {
          setDownloads((d) => ({
            ...d,
            [id]: { status: 'failed', percent: 0, error: r?.error.message ?? 'Failed' }
          }))
        }
      })
    },
    cancel: (id) => {
      void rpc<ActionResult>({ type: 'models.cancel', id })
      setDownloads((d) => ({ ...d, [id]: { status: 'cancelled', percent: 0 } }))
    },
    use: (id) => void act(id, { type: 'models.activate', id, kind: tab }),
    remove: (card) => {
      if (window.confirm(`Delete "${card.name}"? This removes its files from disk.`)) {
        void act(card.id, { type: 'models.delete', id: card.id })
      }
    }
  }

  return (
    <Screen title="Models" onBack={props.onBack}>
      <div className="flex flex-col gap-2 px-3 pt-3">
        <PillTabs label="Model kind" tabs={TABS} value={tab} onChange={setTab} />
        <label className="flex items-center gap-2 rounded-md border border-border-light px-2 py-1.5 text-text-muted focus-within:border-primary">
          <MagnifyingGlass size={14} />
          <input
            aria-label="Search models"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search models"
            className="min-w-0 flex-1 bg-transparent text-h3 text-text placeholder:text-text-disabled focus:outline-none"
          />
        </label>
        {error && (
          <p role="status" className="text-meta text-text-secondary">
            {error}
          </p>
        )}
      </div>
      <ul className="flex flex-col gap-2 p-3">
        {inventory === null && !error && (
          <li className="flex items-center gap-2 text-meta text-text-muted">
            <Spinner /> Loading models
          </li>
        )}
        {inventory && cards.length === 0 && (
          <li className="text-meta text-text-muted">No {KIND_LABEL[tab]} models match.</li>
        )}
        {cards.map((card) => (
          <Card
            key={card.id}
            card={card}
            progress={downloads[card.id]}
            busy={busy === card.id}
            handlers={handlers}
          />
        ))}
      </ul>
    </Screen>
  )
}

interface CardHandlers {
  download(id: string): void
  cancel(id: string): void
  use(id: string): void
  remove(card: ModelCard): void
}

function Card(props: {
  card: ModelCard
  progress: DownloadProgress | undefined
  busy: boolean
  handlers: CardHandlers
}) {
  const { card, progress } = props
  const meta = [card.org, card.params, card.sizeBytes ? formatBytes(card.sizeBytes) : null]
    .filter(Boolean)
    .join(' · ')
  const downloading = progress && isInFlight(progress)
  return (
    <li
      aria-label={card.name}
      className={`group relative overflow-hidden rounded-md border p-3 ${
        card.state === 'active' ? 'border-primary/50 bg-primary/5' : 'border-border bg-surface/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-h3 text-text">{card.name}</div>
          {meta && <div className="text-meta text-text-muted">{meta}</div>}
        </div>
        {card.state === 'installed' && (
          <button
            type="button"
            aria-label={`Delete ${card.name}`}
            onClick={() => props.handlers.remove(card)}
            className="text-text-disabled opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100"
          >
            <Trash size={14} />
          </button>
        )}
      </div>
      {card.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-border-light px-1.5 text-label uppercase tracking-wider text-text-muted"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-meta">
        <CardAction {...props} downloading={Boolean(downloading)} />
      </div>
      {downloading && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-light">
          <div className="h-full bg-primary" style={{ width: `${progress.percent}%` }} />
        </div>
      )}
    </li>
  )
}

function CardAction(props: {
  card: ModelCard
  progress: DownloadProgress | undefined
  busy: boolean
  downloading: boolean
  handlers: CardHandlers
}) {
  const { card, progress, handlers } = props
  const button =
    'rounded-md border border-border-light px-2.5 py-1 uppercase tracking-wider text-text-secondary hover:border-primary hover:text-primary active:scale-95'
  if (card.state === 'active') {
    return (
      <span className="flex items-center gap-1 uppercase tracking-wider text-primary">
        <CheckCircle size={13} weight="fill" /> Active
      </span>
    )
  }
  if (card.state === 'coming-soon') {
    return <span className="text-text-muted">{card.note ?? 'Coming soon'}</span>
  }
  if (props.downloading && progress) {
    return (
      <>
        <span className="text-text-muted">
          {progress.percent}% · {progressLine(progress)}
        </span>
        <button type="button" className={button} onClick={() => handlers.cancel(card.id)}>
          Cancel
        </button>
      </>
    )
  }
  if (card.state === 'installed') {
    return (
      <button
        type="button"
        className={button}
        disabled={props.busy}
        onClick={() => handlers.use(card.id)}
      >
        {props.busy ? 'Switching' : 'Use'}
      </button>
    )
  }
  return (
    <>
      {progress?.status === 'failed' && (
        <span className="text-error">{progress.error ?? 'Download failed'}</span>
      )}
      <button type="button" className={button} onClick={() => handlers.download(card.id)}>
        <span className="flex items-center gap-1">
          <DownloadSimple size={12} /> {progress?.status === 'failed' ? 'Try again' : 'Download'}
        </span>
      </button>
    </>
  )
}
