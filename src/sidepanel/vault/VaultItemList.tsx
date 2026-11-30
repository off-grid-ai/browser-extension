// The vault's item list: placeholder rows while the desktop's first list is on its way, then
// the items, or "Nothing here yet." only once the desktop has said so.

import { AnimatePresence } from 'motion/react'
import { Key } from '@phosphor-icons/react'
import type { ItemSummary } from '@shared/vault/protocol'
import { busyWhile, listView } from '@shared/load-view'
import { EmptyNote, ListSkeleton, Working } from '../alive-states'
import { Button } from '../Button'
import { ItemRow } from './VaultParts'

const NEXT =
  'rounded-md border border-border-light px-2.5 py-1 text-meta text-text-secondary hover:border-primary hover:text-primary'

export function VaultItemList(props: {
  /** The desktop has answered the list at least once since the vault unlocked. */
  readonly listed: boolean
  readonly items: readonly ItemSummary[]
  readonly query: string
  readonly onOpen: (uuid: string) => void
  /** What an empty vault offers next: add the first item, or bring them from another manager. */
  readonly addLabel?: string
  readonly onAdd?: () => void
  readonly onImport?: () => void
}) {
  const view = listView(props.listed, props.items.length)
  return (
    <ul aria-label="Vault items" aria-busy={busyWhile(view)} className="flex flex-col">
      {view === 'loading' && (
        <li>
          <Working className="px-2 pt-2">Loading vault items</Working>
          <ListSkeleton rows={3} />
        </li>
      )}
      {view === 'empty' && (
        <li>
          <EmptyNote icon={<Key size={16} />}>
            {props.query.trim() ? 'No items match.' : 'Nothing here yet.'}
          </EmptyNote>
          {!props.query.trim() && (props.onAdd || props.onImport) && (
            <div className="flex justify-center gap-2 pb-3">
              {props.onAdd && (
                <Button onClick={props.onAdd} className={NEXT}>
                  {props.addLabel ?? 'Add'}
                </Button>
              )}
              {props.onImport && (
                <Button onClick={props.onImport} className={NEXT}>
                  Import
                </Button>
              )}
            </div>
          )}
        </li>
      )}
      <AnimatePresence initial={false}>
        {props.items.map((item, index) => (
          <ItemRow
            key={item.uuid}
            index={index}
            item={item}
            query={props.query}
            onOpen={props.onOpen}
          />
        ))}
      </AnimatePresence>
    </ul>
  )
}
