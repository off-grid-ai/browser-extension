// The vault list's parts: the locked notice, the tools menu and one item row.

import { motion } from 'motion/react'
import { Highlight } from '@offgrid/operator-ui/operator/presence'
import {
  CaretRight,
  CreditCard,
  Key,
  LockSimple,
  Note,
  Password,
  ShieldCheck,
  Star,
  UserList
} from '@phosphor-icons/react'
import type { EntryKind, ItemSummary } from '@shared/vault/protocol'
import { EASE, TAP, useArrive } from '../alive-controls'

export const KIND_ICON: Record<EntryKind, typeof Key> = {
  login: Key,
  note: Note,
  card: CreditCard,
  identity: UserList,
  authenticator: ShieldCheck
}

export function Locked(props: { onUnlock: () => void }) {
  const arrive = useArrive()
  return (
    <motion.div {...arrive()} className="flex items-start justify-between gap-3 p-3">
      <p className="text-meta text-text-secondary">
        The vault is locked. It unlocks in Off Grid AI Desktop, in its own window, so a web page can
        never fake the prompt.
      </p>
      <motion.button
        type="button"
        whileTap={TAP}
        onClick={props.onUnlock}
        className={`group flex shrink-0 items-center gap-1.5 ${FILL}`}
      >
        <LockSimple
          size={12}
          className="transition-transform duration-300 group-hover:-translate-y-px group-hover:-rotate-12"
        />{' '}
        Unlock
      </motion.button>
    </motion.div>
  )
}

const FILL =
  'rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)]'

export function ToolsMenu(props: {
  onPick: (view: 'generator' | 'security' | 'transfer') => void
}) {
  const items = [
    { view: 'generator' as const, label: 'Password generator', icon: <Password size={16} /> },
    { view: 'security' as const, label: 'Security check', icon: <ShieldCheck size={16} /> },
    { view: 'transfer' as const, label: 'Import and export', icon: <Note size={16} /> }
  ]
  // Opens from the tools button above it: glass, its items in sequence.
  return (
    <motion.ul
      role="menu"
      initial={{ opacity: 0, scale: 0.96, y: -6, filter: 'blur(6px)' }}
      animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.97, y: -4, filter: 'blur(4px)' }}
      transition={{ duration: 0.28, ease: EASE }}
      className="mx-3 mt-2 origin-top-right rounded-md border border-border-light bg-surface/80 p-1 shadow-[0_18px_40px_-24px_rgb(0_0_0/0.8)] backdrop-blur-md"
    >
      {items.map((item, index) => (
        <motion.li
          key={item.view}
          initial={{ opacity: 0, x: 6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.3, ease: EASE, delay: 0.04 + index * 0.04 }}
        >
          <motion.button
            type="button"
            role="menuitem"
            whileTap={TAP}
            onClick={() => props.onPick(item.view)}
            className="group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-h3 text-text-secondary transition-colors duration-200 hover:bg-surface-light hover:text-text"
          >
            <span className="text-text-muted transition-[color,transform] duration-300 group-hover:scale-110 group-hover:text-primary">
              {item.icon}
            </span>
            {item.label}
          </motion.button>
        </motion.li>
      ))}
    </motion.ul>
  )
}

export function ItemRow(props: {
  item: ItemSummary
  index: number
  query: string
  onOpen: (uuid: string) => void
}) {
  const Icon = KIND_ICON[props.item.kind]
  const arrive = useArrive()
  return (
    <motion.li
      layout="position"
      {...arrive(props.index)}
      exit={{ opacity: 0, filter: 'blur(4px)', transition: { duration: 0.18 } }}
    >
      <motion.button
        type="button"
        whileTap={TAP}
        onClick={() => props.onOpen(props.item.uuid)}
        className="group flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors duration-200 hover:bg-surface-light"
      >
        <Icon
          size={16}
          className="shrink-0 text-text-muted transition-[color,transform] duration-300 group-hover:scale-110 group-hover:text-text-secondary"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-h3 text-text">
            <Highlight text={props.item.title} query={props.query} />
          </span>
          <span className="block truncate text-meta text-text-muted">
            <Highlight text={props.item.subtitle} query={props.query} />
          </span>
        </span>
        {props.item.favorite && <Star size={12} weight="fill" className="text-primary" />}
        {/* Opens on press: the arrow leans in on hover. */}
        <CaretRight
          size={12}
          aria-hidden="true"
          className="shrink-0 -translate-x-1 text-text-muted opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
        />
      </motion.button>
    </motion.li>
  )
}
