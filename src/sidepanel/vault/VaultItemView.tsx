// One vault item: view with copy and reveal, a live authenticator code, fill, edit, delete;
// or a blank form for a new item. Field rules are shared/vault/edit.ts.

import { useEffect, useState, type MouseEvent } from 'react'
import { Eye, EyeSlash, PencilSimple, ShareNetwork, Sparkle, Trash } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import {
  TOGGLE_ON,
  applyField,
  emptyItem,
  FIELDS,
  fieldText,
  readyToSave,
  type FieldSpec
} from '@shared/vault/edit'
import { DEFAULT_SPEC } from '@shared/vault/generator-options'
import type { EntryKind, VaultItem } from '@shared/vault/protocol'
import { IconButton } from '../IconButton'
import { Screen } from '../ui'
import { Row, StatusLine, TAP, Toggle, useArrive } from '../alive-controls'
import { Working } from '../alive-states'
import { refusalText } from '@shared/vault/copy'
import { vaultCall } from './useVault'
import { CopyButton, StrengthBar, SwapIcon, TotpCode } from './VaultBits'

export interface VaultItemViewProps {
  readonly uuid?: string
  readonly kind?: EntryKind
  /** A password to start a new login with, from the generator. */
  readonly password?: string
  /** The desktop keeps the fields older ones do not (edit.ts `later`). */
  readonly newerItems: boolean
  /** Resolves to why nothing was filled, or null when it filled. */
  readonly onFill: (uuid: string, e: MouseEvent) => Promise<string | null>
  readonly onBack: () => void
}

const startItem = (kind: EntryKind, password?: string): VaultItem => {
  const item = emptyItem(kind)
  return password && item.kind === 'login' ? { ...item, password } : item
}

export function VaultItemView(props: VaultItemViewProps) {
  const [item, setItem] = useState<VaultItem | null>(
    props.uuid ? null : startItem(props.kind ?? 'login', props.password)
  )
  const [editing, setEditing] = useState(!props.uuid)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!props.uuid) {
      return
    }
    void vaultCall({ type: 'get', uuid: props.uuid }).then((r) => {
      if (r?.type === 'item') {
        setItem(r.item)
      } else {
        setError('Could not open this item.')
      }
    })
  }, [props.uuid])

  const save = async () => {
    if (!item) {
      return
    }
    const ready = readyToSave(item)
    if (!ready.ok) {
      setError(ready.reason)
      return
    }
    const r = await vaultCall(
      props.uuid
        ? { type: 'update', uuid: props.uuid, item: ready.item }
        : { type: 'create', item: ready.item }
    )
    if (r?.type === 'saved') {
      props.onBack()
    } else {
      setError(refusalText(r, 'Off Grid AI Desktop did not save it.'))
    }
  }

  // A share link is made on the desktop, which holds the item: the browser never gets the secret.
  const share = async () => {
    if (!props.uuid) {
      return
    }
    const r = await vaultCall({ type: 'share', uuid: props.uuid })
    setError(
      r?.type === 'shareShown'
        ? 'Opened in Off Grid AI Desktop. Make the link there.'
        : refusalText(r, 'Update Off Grid AI Desktop to share from here.')
    )
  }

  const remove = async () => {
    if (props.uuid && window.confirm(`Delete "${item?.title}" from the vault?`)) {
      await vaultCall({ type: 'delete', uuid: props.uuid })
      props.onBack()
    }
  }

  const title = item?.title || (props.uuid ? 'Item' : 'New item')
  return (
    <Screen
      title={title}
      onBack={props.onBack}
      actions={
        props.uuid &&
        !editing && (
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)}>
              <PencilSimple size={16} />
            </IconButton>
            <IconButton label="Share" onClick={() => void share()}>
              <ShareNetwork size={16} />
            </IconButton>
            <IconButton label="Delete" onClick={() => void remove()}>
              <Trash size={16} />
            </IconButton>
          </>
        )
      }
    >
      {!item ? (
        error ? (
          <p className="p-3 text-meta text-text-muted">{error}</p>
        ) : (
          <Working className="p-3">Opening</Working>
        )
      ) : (
        <ItemBody
          item={item}
          editing={editing}
          newerItems={props.newerItems}
          {...(props.uuid ? { uuid: props.uuid } : {})}
          onFill={(uuid, e) => void props.onFill(uuid, e).then(setError)}
          onChange={setItem}
          onSave={() => void save()}
          error={error}
        />
      )}
    </Screen>
  )
}

function ViewField(props: {
  spec: FieldSpec
  value: string
  arrive: ReturnType<ReturnType<typeof useArrive>>
}) {
  const [shown, setShown] = useState(false)
  if (!props.value) {
    return null
  }
  const masked = props.spec.secret && !shown
  return (
    <motion.div {...props.arrive} className="group border-b border-border/70 py-2">
      <div className="text-label uppercase tracking-wider text-text-muted transition-colors duration-300 group-hover:text-text-secondary">
        {props.spec.label}
      </div>
      <div className="flex items-center gap-1">
        {/* Same span either way; the switch between mask and value resolves out of a blur. */}
        <motion.span
          key={masked ? 'masked' : 'shown'}
          initial={props.spec.secret ? { opacity: 0, filter: 'blur(6px)' } : false}
          animate={{ opacity: 1, filter: 'blur(0px)' }}
          transition={{ duration: 0.3 }}
          className={`min-w-0 flex-1 break-words text-h3 text-text ${props.spec.multiline ? 'whitespace-pre-wrap' : ''}`}
        >
          {masked ? '•'.repeat(Math.min(12, props.value.length)) : props.value}
        </motion.span>
        {props.spec.secret && (
          <IconButton
            label={shown ? `Hide ${props.spec.label}` : `Show ${props.spec.label}`}
            onClick={() => setShown((s) => !s)}
          >
            <SwapIcon id={shown ? 'hide' : 'show'}>
              {shown ? <EyeSlash size={14} /> : <Eye size={14} />}
            </SwapIcon>
          </IconButton>
        )}
        <CopyButton
          label={`Copy ${props.spec.label}`}
          onCopy={() => void navigator.clipboard.writeText(props.value)}
        />
      </div>
    </motion.div>
  )
}

function EditField(props: {
  spec: FieldSpec
  item: VaultItem
  onChange: (item: VaultItem) => void
}) {
  const { spec, item } = props
  const value = fieldText(item, spec.key)
  const [shown, setShown] = useState(false)
  const set = (text: string) => props.onChange(applyField(item, spec.key, text))
  const input =
    'w-full rounded-md border border-border-light bg-surface/60 px-2 py-1.5 text-h3 text-text backdrop-blur-sm transition-colors placeholder:text-text-disabled hover:border-text-disabled focus:border-primary focus:outline-none'
  if (spec.toggle) {
    const on = value === TOGGLE_ON
    return (
      <Row label={spec.label}>
        <Toggle label={spec.label} checked={on} onChange={(v) => set(v ? TOGGLE_ON : '')} />
      </Row>
    )
  }
  return (
    <label className="flex flex-col gap-1 py-1.5">
      <span className="text-label uppercase tracking-wider text-text-muted">{spec.label}</span>
      {spec.multiline ? (
        <textarea
          aria-label={spec.label}
          rows={4}
          value={value}
          onChange={(e) => set(e.target.value)}
          className={input}
        />
      ) : (
        <span className="flex items-center gap-1">
          <input
            aria-label={spec.label}
            type={spec.secret && !shown ? 'password' : 'text'}
            value={value}
            inputMode={spec.numeric ? 'numeric' : undefined}
            placeholder={spec.placeholder}
            onChange={(e) => set(e.target.value)}
            className={input}
            autoComplete="off"
          />
          {spec.secret && (
            <IconButton
              label={shown ? `Hide ${spec.label}` : `Show ${spec.label}`}
              onClick={() => setShown((v) => !v)}
            >
              <SwapIcon id={shown ? 'hide' : 'show'}>
                {shown ? <EyeSlash size={14} /> : <Eye size={14} />}
              </SwapIcon>
            </IconButton>
          )}
          {spec.generate && (
            <IconButton
              label="Generate password"
              onClick={() => {
                void vaultCall({ type: 'generatePassword', spec: DEFAULT_SPEC }).then((r) => {
                  if (r?.type === 'password') {
                    set(r.password)
                  }
                })
                setShown(true)
              }}
            >
              <Sparkle size={14} />
            </IconButton>
          )}
        </span>
      )}
      {spec.generate && value && <StrengthBar password={value} />}
    </label>
  )
}

const PRIMARY =
  'rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)]'

function ItemBody(props: {
  item: VaultItem
  editing: boolean
  newerItems: boolean
  uuid?: string
  onFill: (uuid: string, e: MouseEvent) => void
  onChange: (item: VaultItem) => void
  onSave: () => void
  error: string | null
}) {
  const arrive = useArrive()
  return (
    <div className="flex flex-col gap-1 p-3">
      {!props.editing && props.uuid && props.item.kind !== 'key' && (
        <motion.button
          type="button"
          whileTap={TAP}
          onClick={(e) => props.onFill(props.uuid as string, e)}
          className={`mb-2 self-start ${PRIMARY}`}
        >
          Fill on this page
        </motion.button>
      )}
      {FIELDS[props.item.kind]
        .filter((spec) => props.newerItems || !spec.later)
        .map((spec, index) =>
          props.editing ? (
            <EditField key={spec.key} spec={spec} item={props.item} onChange={props.onChange} />
          ) : spec.toggle ? null : (
            <ViewField
              key={spec.key}
              spec={spec}
              value={fieldText(props.item, spec.key)}
              arrive={arrive(index)}
            />
          )
        )}
      {!props.editing &&
        (props.item.kind === 'login' || props.item.kind === 'authenticator') &&
        props.item.totpSecret && <TotpCode secret={props.item.totpSecret} />}
      {props.editing && (
        <div className="mt-3 flex items-center gap-2">
          <motion.button type="button" whileTap={TAP} onClick={props.onSave} className={PRIMARY}>
            Save
          </motion.button>
        </div>
      )}
      <StatusLine text={props.error} />
    </div>
  )
}
