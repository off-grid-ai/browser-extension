// The vault, LastPass-style: what fits this site on top, then every item by type, with
// search, add, the generator, the security check and import/export one tap away.
//
// The data lives in Off Grid AI Desktop and arrives over the desktop link; nothing here is
// stored by the extension.

import { useEffect, useId, useState, type MouseEvent } from 'react'
import {
  CreditCard,
  DotsThreeVertical,
  Key,
  LockSimple,
  LockSimpleOpen,
  MagnifyingGlass,
  Note,
  Password,
  Plus,
  ShieldCheck,
  Star,
  UserList
} from '@phosphor-icons/react'
import type { EntryKind, ItemSummary } from '@shared/vault/protocol'
import { IconButton } from '../IconButton'
import { VaultGateNotice } from './VaultGateNotice'
import { PillTabs, Screen, SectionLabel, Spinner, TabPanel } from '../ui'
import { useVault } from './useVault'
import { VaultItemView } from './VaultItemView'
import { VaultGenerator } from './VaultGenerator'
import { VaultSecurity } from './VaultSecurity'
import { VaultTransfer } from './VaultTransfer'

type Tab = 'all' | EntryKind
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'login', label: 'Passwords' },
  { id: 'note', label: 'Notes' },
  { id: 'card', label: 'Cards' },
  { id: 'identity', label: 'Addresses' },
  { id: 'authenticator', label: 'Authenticator' }
]

export const KIND_ICON: Record<EntryKind, typeof Key> = {
  login: Key,
  note: Note,
  card: CreditCard,
  identity: UserList,
  authenticator: ShieldCheck
}

type Sub =
  | { view: 'list' }
  | { view: 'item'; uuid: string }
  | { view: 'new'; kind: EntryKind }
  | { view: 'generator' }
  | { view: 'security' }
  | { view: 'transfer' }

/** The screen a sub-view replaces the list with, or null for the list. */
function renderSub(
  sub: Sub,
  vault: ReturnType<typeof useVault>,
  nav: { readonly setSub: (next: Sub) => void; readonly back: () => void }
): React.ReactElement | null {
  const { setSub, back } = nav
  switch (sub.view) {
    case 'item':
    case 'new':
      return (
        <VaultItemView
          {...(sub.view === 'item' ? { uuid: sub.uuid } : { kind: sub.kind })}
          canFill={vault.site.origin !== null}
          onFill={async (uuid, e) => {
            const outcome = await vault.fill(uuid, e.isTrusted)
            if (outcome.ok) {
              back()
            }
            return outcome.ok ? null : outcome.text
          }}
          onBack={back}
        />
      )
    case 'generator':
      return <VaultGenerator onBack={back} />
    case 'security':
      return <VaultSecurity onBack={back} onOpen={(uuid) => setSub({ view: 'item', uuid })} />
    case 'transfer':
      return <VaultTransfer onBack={back} />
    default:
      return null
  }
}

export function VaultScreen(props: {
  readonly onBack: () => void
  /** Open searched for this, as "View saved logins for this site" asks. */
  readonly initialQuery?: string
}) {
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState(props.initialQuery ?? '')
  const [sub, setSub] = useState<Sub>({ view: 'list' })
  const [menu, setMenu] = useState(false)
  const vault = useVault({ ...(tab === 'all' ? {} : { kind: tab }), query })
  const back = () => {
    setSub({ view: 'list' })
    void vault.refresh()
  }

  // Locked (here, in the desktop, or by its timer): nothing loaded from the vault stays on
  // screen. The views unmount, so what they held goes with them.
  const open = vault.state === 'unlocked'
  const locked = vault.state === 'locked'
  useEffect(() => {
    if (locked) {
      setSub((current) => (current.view === 'generator' ? current : { view: 'list' }))
    }
  }, [locked])
  const subView = open || sub.view === 'generator' ? renderSub(sub, vault, { setSub, back }) : null
  if (subView) {
    return subView
  }

  return (
    <Screen
      title="Vault"
      onBack={props.onBack}
      actions={
        <>
          {vault.state === 'unlocked' && (
            <IconButton label="Lock vault" onClick={() => void vault.lock()}>
              <LockSimpleOpen size={16} />
            </IconButton>
          )}
          <IconButton label="Vault tools" active={menu} onClick={() => setMenu((m) => !m)}>
            <DotsThreeVertical size={18} />
          </IconButton>
        </>
      }
    >
      {menu && (
        <ToolsMenu
          onPick={(view) => {
            setMenu(false)
            setSub({ view })
          }}
        />
      )}
      {vault.state === 'checking' && (
        <p className="flex items-center gap-2 p-4 text-meta text-text-muted">
          <Spinner /> Connecting to Off Grid AI Desktop
        </p>
      )}
      {vault.state !== 'checking' && (
        <VaultGateNotice gate={vault.state} onPaired={() => void vault.refresh()} />
      )}
      {locked && (
        <div className="flex flex-col items-start gap-3 p-4">
          <p className="text-h3 text-text-secondary">
            The vault is locked. It unlocks in Off Grid AI Desktop, in its own window, so a web page
            can never fake the prompt.
          </p>
          <button
            type="button"
            onClick={() => void vault.unlock()}
            className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background"
          >
            <LockSimple size={12} /> Unlock
          </button>
        </div>
      )}
      {vault.state === 'unlocked' && (
        <Unlocked
          vault={vault}
          tab={tab}
          setTab={setTab}
          query={query}
          setQuery={setQuery}
          open={(uuid) => setSub({ view: 'item', uuid })}
          add={(kind) => setSub({ view: 'new', kind })}
        />
      )}
    </Screen>
  )
}

function ToolsMenu(props: { onPick: (view: 'generator' | 'security' | 'transfer') => void }) {
  const items = [
    { view: 'generator' as const, label: 'Password generator', icon: <Password size={16} /> },
    { view: 'security' as const, label: 'Security check', icon: <ShieldCheck size={16} /> },
    { view: 'transfer' as const, label: 'Import and export', icon: <Note size={16} /> }
  ]
  return (
    <ul role="menu" className="mx-3 mt-2 rounded-md border border-border-light bg-surface p-1">
      {items.map((item) => (
        <li key={item.view}>
          <button
            type="button"
            role="menuitem"
            onClick={() => props.onPick(item.view)}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-h3 text-text-secondary hover:bg-surface-light hover:text-text"
          >
            <span className="text-text-muted">{item.icon}</span>
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  )
}

function Unlocked(props: {
  vault: ReturnType<typeof useVault>
  tab: Tab
  setTab: (t: Tab) => void
  query: string
  setQuery: (q: string) => void
  open: (uuid: string) => void
  add: (kind: EntryKind) => void
}) {
  const { vault } = props
  const addKind: EntryKind = props.tab === 'all' ? 'login' : props.tab
  const tabsId = useId()
  return (
    <div className="flex flex-col gap-2 p-3">
      {vault.matches.length > 0 && (
        <section
          aria-label="On this site"
          className="rounded-md border border-primary/40 bg-primary/5 p-2"
        >
          <SectionLabel>On this site</SectionLabel>
          <ul>
            {vault.matches.map((m) => (
              <li key={m.uuid} className="flex items-center gap-2 py-1">
                <Key size={14} className="text-text-muted" />
                <button
                  type="button"
                  onClick={() => props.open(m.uuid)}
                  className="min-w-0 flex-1 truncate text-left text-h3 text-text"
                >
                  {m.title}
                  <span className="ml-2 text-meta text-text-muted">{m.username}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Fill ${m.title}`}
                  onClick={(e: MouseEvent) => void vault.fill(m.uuid, e.isTrusted)}
                  className="rounded-md bg-primary px-2.5 py-1 text-label uppercase tracking-wider text-background active:scale-95"
                >
                  Fill
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {vault.notice && (
        <p role="status" className="text-meta text-text-secondary">
          {vault.notice}
        </p>
      )}
      <PillTabs
        label="Item type"
        idBase={tabsId}
        tabs={TABS}
        value={props.tab}
        onChange={props.setTab}
      />
      <div className="flex gap-2">
        <label className="flex flex-1 items-center gap-2 rounded-md border border-border-light px-2 py-1.5 text-text-muted focus-within:border-primary">
          <MagnifyingGlass size={14} />
          <input
            aria-label="Search vault"
            value={props.query}
            onChange={(e) => props.setQuery(e.target.value)}
            placeholder="Search vault"
            className="min-w-0 flex-1 bg-transparent text-h3 text-text placeholder:text-text-disabled focus:outline-none"
          />
        </label>
        <IconButton
          label={`Add ${addKind === 'identity' ? 'address' : addKind}`}
          variant="solid"
          onClick={() => props.add(addKind)}
        >
          <Plus size={16} weight="bold" />
        </IconButton>
      </div>
      <TabPanel idBase={tabsId} value={props.tab}>
        <ul aria-label="Vault items" className="flex flex-col">
          {vault.items.length === 0 && (
            <li className="py-3 text-meta text-text-muted">Nothing here yet.</li>
          )}
          {vault.items.map((item) => (
            <ItemRow key={item.uuid} item={item} onOpen={props.open} />
          ))}
        </ul>
      </TabPanel>
    </div>
  )
}

function ItemRow(props: { item: ItemSummary; onOpen: (uuid: string) => void }) {
  const Icon = KIND_ICON[props.item.kind]
  return (
    <li>
      <button
        type="button"
        onClick={() => props.onOpen(props.item.uuid)}
        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-surface-light"
      >
        <Icon size={16} className="shrink-0 text-text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-h3 text-text">{props.item.title}</span>
          <span className="block truncate text-meta text-text-muted">{props.item.subtitle}</span>
        </span>
        {props.item.favorite && <Star size={12} weight="fill" className="text-primary" />}
      </button>
    </li>
  )
}
