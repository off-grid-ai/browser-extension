// The vault, LastPass-style: what fits this site on top, then every item by type, with
// search, add, the generator, the security check and import/export one tap away.
//
// The data lives in Off Grid AI Desktop and arrives over the desktop link; nothing here is
// stored by the extension.

import { useEffect, useId, useState, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AutoHeight } from '@offgrid/operator-ui/operator/presence'
import { DotsThreeVertical, Key, LockSimpleOpen, Password, Plus } from '@phosphor-icons/react'
import browser from 'webextension-polyfill'
import type { EntryKind } from '@shared/vault/protocol'
import type { SiteProblem } from '@shared/vault/site-problem'
import { ALL_SITES } from '@shared/bridge/task-access'
import { Button } from '../Button'
import { IconButton } from '../IconButton'
import { VaultGateNotice } from './VaultGateNotice'
import { KIND_ICON, ToolsMenu } from './VaultParts'
import { PillTabs, Screen, SectionLabel, TabPanel } from '../ui'
import { StatusLine, TAP, useArrive } from '../alive-controls'
import { SearchField, Working } from '../alive-states'
import { useVault } from './useVault'
import { VaultItemView } from './VaultItemView'
import { VaultItemList } from './VaultItemList'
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
  { id: 'authenticator', label: 'Authenticator' },
  { id: 'key', label: 'API keys' }
]

const ADD_LABEL: Record<EntryKind, string> = {
  login: 'Add login',
  note: 'Add note',
  card: 'Add card',
  identity: 'Add address',
  authenticator: 'Add authenticator',
  key: 'Add API key'
}

type Sub =
  | { view: 'list' }
  | { view: 'item'; uuid: string }
  | { view: 'new'; kind: EntryKind; password?: string }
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
          {...(sub.view === 'item'
            ? { uuid: sub.uuid }
            : { kind: sub.kind, password: sub.password ?? '' })}
          newerItems={vault.newerItems}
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
      return (
        <VaultGenerator
          onBack={back}
          onSave={(password) => setSub({ view: 'new', kind: 'login', password })}
        />
      )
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
            <Button
              variant="ghost"
              onClick={() => setSub({ view: 'generator' })}
              className="flex items-center gap-1.5 rounded-md border border-primary px-2 py-1 text-meta text-primary hover:bg-primary/10"
            >
              <Password size={14} aria-hidden />
              Generate
            </Button>
          )}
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
      <AutoHeight>
        <AnimatePresence initial={false}>
          {menu && (
            <ToolsMenu
              onPick={(view) => {
                setMenu(false)
                setSub({ view })
              }}
            />
          )}
        </AnimatePresence>
      </AutoHeight>
      {vault.state === 'checking' && (
        <Working className="p-3">Connecting to Off Grid AI Desktop</Working>
      )}
      {vault.state !== 'checking' && (
        <VaultGateNotice
          gate={vault.state}
          waiting={vault.waiting}
          notice={vault.notice}
          onPaired={() => void vault.refresh()}
          onShowVault={() => void vault.unlock()}
          onRetry={() => void vault.refresh()}
        />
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
          importItems={() => setSub({ view: 'transfer' })}
        />
      )}
    </Screen>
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
  importItems: () => void
}) {
  const { vault } = props
  const addKind: EntryKind = props.tab === 'all' ? 'login' : props.tab
  const tabsId = useId()
  const arrive = useArrive()
  return (
    <div className="flex flex-col gap-2 p-3">
      {vault.matches.length > 0 && (
        <motion.section
          aria-label="On this site"
          {...arrive()}
          className="rounded-md border border-primary/40 bg-primary/5 p-2 shadow-[0_0_30px_-18px_rgb(var(--og-rgb-primary)/0.9)] backdrop-blur-sm"
        >
          <SectionLabel>On this site</SectionLabel>
          <ul>
            {vault.matches.map((m, index) => (
              <motion.li
                key={m.uuid}
                {...arrive(index + 1)}
                className="group flex items-center gap-2 rounded-md py-1"
              >
                <Key
                  size={14}
                  className="text-text-muted transition-colors duration-300 group-hover:text-primary"
                />
                <Button
                  variant="ghost"
                  onClick={() => props.open(m.uuid)}
                  className="min-w-0 flex-1 truncate text-left text-h3 text-text"
                >
                  {m.title}
                  <span className="ml-2 text-meta text-text-muted">{m.username}</span>
                </Button>
                <motion.button
                  type="button"
                  aria-label={`Fill ${m.title}`}
                  whileTap={TAP}
                  onClick={(e: MouseEvent) => void vault.fill(m.uuid, e.isTrusted)}
                  className="rounded-md bg-primary px-2.5 py-1 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_18px_-6px_rgb(var(--og-rgb-primary)/0.95)]"
                >
                  Fill
                </motion.button>
              </motion.li>
            ))}
          </ul>
        </motion.section>
      )}
      {vault.matches.length === 0 && vault.site.problem && (
        <SiteProblemLine problem={vault.site.problem} onAllowed={() => void vault.refresh()} />
      )}
      <StatusLine text={vault.notice} className="text-meta text-text-secondary" />
      <PillTabs
        label="Item type"
        idBase={tabsId}
        tabs={TABS.filter(({ id }) => id !== 'key' || vault.newerItems)}
        value={props.tab}
        onChange={props.setTab}
      />
      <div className="flex items-center gap-2">
        <SearchField
          label="Search vault"
          value={props.query}
          onChange={props.setQuery}
          className="flex-1"
        />
        <IconButton label={ADD_LABEL[addKind]} variant="solid" onClick={() => props.add(addKind)}>
          <Plus size={16} weight="bold" />
        </IconButton>
      </div>
      <TabPanel idBase={tabsId} value={props.tab}>
        <VaultItemList
          listed={vault.listed}
          items={vault.items}
          query={props.query}
          onOpen={props.open}
          addLabel={ADD_LABEL[addKind]}
          onAdd={() => props.add(addKind)}
          onImport={props.importItems}
        />
      </TabPanel>
    </div>
  )
}

/** Why "On this site" is missing, where it would be, with the grant when access is the fix. */
function SiteProblemLine(props: { problem: SiteProblem; onAllowed: () => void }) {
  return (
    <div role="status" className="flex items-center justify-between gap-2 px-1">
      <p className="text-meta text-text-muted">{props.problem.text}</p>
      {props.problem.needsAccess && (
        <Button
          onClick={() =>
            void browser.permissions
              .request(ALL_SITES)
              .then((ok) => ok && props.onAllowed())
              .catch(() => undefined)
          }
          className="shrink-0 rounded-md border border-primary px-2 py-1 text-meta text-primary hover:bg-primary/10"
        >
          Allow on all sites
        </Button>
      )}
    </div>
  )
}

export { KIND_ICON }
