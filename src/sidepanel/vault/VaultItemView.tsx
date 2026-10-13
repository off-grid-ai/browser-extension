// One vault item: view with copy and reveal, a live authenticator code, fill, edit, delete;
// or a blank form for a new item. Field rules are shared/vault/edit.ts.

import { useEffect, useState, type MouseEvent } from 'react'
import { Copy, Eye, EyeSlash, PencilSimple, Sparkle, Trash } from '@phosphor-icons/react'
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
import type { Strength } from '@shared/vault/types'
import type { EntryKind, VaultItem } from '@shared/vault/protocol'
import { IconButton } from '../IconButton'
import { Row, Screen, Spinner, Toggle } from '../ui'
import { refusalText } from '@shared/vault/copy'
import { vaultCall } from './useVault'

export interface VaultItemViewProps {
  readonly uuid?: string
  readonly kind?: EntryKind
  readonly canFill: boolean
  /** Resolves to why nothing was filled, or null when it filled. */
  readonly onFill: (uuid: string, e: MouseEvent) => Promise<string | null>
  readonly onBack: () => void
}

export function VaultItemView(props: VaultItemViewProps) {
  const [item, setItem] = useState<VaultItem | null>(
    props.uuid ? null : emptyItem(props.kind ?? 'login')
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
            <IconButton label="Delete" onClick={() => void remove()}>
              <Trash size={16} />
            </IconButton>
          </>
        )
      }
    >
      {!item ? (
        <p className="flex items-center gap-2 p-4 text-meta text-text-muted">
          {error ?? (
            <>
              <Spinner /> Opening
            </>
          )}
        </p>
      ) : (
        <ItemBody
          item={item}
          editing={editing}
          {...(props.uuid ? { uuid: props.uuid } : {})}
          canFill={props.canFill}
          onFill={(uuid, e) => void props.onFill(uuid, e).then(setError)}
          onChange={setItem}
          onSave={() => void save()}
          error={error}
        />
      )}
    </Screen>
  )
}

function ViewField(props: { spec: FieldSpec; value: string }) {
  const [shown, setShown] = useState(false)
  if (!props.value) {
    return null
  }
  const masked = props.spec.secret && !shown
  return (
    <div className="group border-b border-border py-2">
      <div className="text-label uppercase tracking-wider text-text-muted">{props.spec.label}</div>
      <div className="flex items-center gap-1">
        <span
          className={`min-w-0 flex-1 break-words text-h3 text-text ${props.spec.multiline ? 'whitespace-pre-wrap' : ''}`}
        >
          {masked ? '•'.repeat(Math.min(12, props.value.length)) : props.value}
        </span>
        {props.spec.secret && (
          <IconButton
            label={shown ? `Hide ${props.spec.label}` : `Show ${props.spec.label}`}
            onClick={() => setShown((s) => !s)}
          >
            {shown ? <EyeSlash size={14} /> : <Eye size={14} />}
          </IconButton>
        )}
        <IconButton
          label={`Copy ${props.spec.label}`}
          onClick={() => void navigator.clipboard.writeText(props.value)}
        >
          <Copy size={14} />
        </IconButton>
      </div>
    </div>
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
    'w-full rounded-md border border-border-light bg-background px-2 py-1.5 text-h3 text-text placeholder:text-text-disabled focus:border-primary focus:outline-none'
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
              {shown ? <EyeSlash size={14} /> : <Eye size={14} />}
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

export function StrengthBar({ password }: { password: string }) {
  const [s, setStrength] = useState<Strength | null>(null)
  useEffect(() => {
    let current = true
    setStrength(null)
    const timer = setTimeout(() => {
      void vaultCall({ type: 'strength', password }).then((r) => {
        if (current) {
          setStrength(r?.type === 'strength' ? r.value : null)
        }
      })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [password])
  if (!s) {
    return null
  }
  return (
    <span className="flex items-center gap-2" aria-label={`Strength: ${s.label}`}>
      <span className="flex h-1 flex-1 gap-0.5">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={`flex-1 rounded-full ${i < s.score ? 'bg-primary' : 'bg-surface-hover'}`}
          />
        ))}
      </span>
      <span className="text-meta text-text-muted">{s.label}</span>
    </span>
  )
}

function TotpCode({ secret }: { secret: string }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const tick = () => {
      const t = Date.now()
      setNow(t)
      void vaultCall({ type: 'previewTotp', secret }).then((r) =>
        setCode(r?.type === 'totp' ? r : null)
      )
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [secret])
  if (!code) {
    return null
  }
  return (
    <div className="border-b border-border py-2">
      <div className="text-label uppercase tracking-wider text-text-muted">Authenticator code</div>
      <div className="flex items-center gap-2">
        <span className="text-h2 tracking-widest text-primary">{code.code}</span>
        <span className="text-meta text-text-muted">
          {Math.max(0, Math.ceil((code.expiresAt - now) / 1000))}s
        </span>
        <IconButton label="Copy code" onClick={() => void navigator.clipboard.writeText(code.code)}>
          <Copy size={14} />
        </IconButton>
      </div>
    </div>
  )
}

function ItemBody(props: {
  item: VaultItem
  editing: boolean
  uuid?: string
  canFill: boolean
  onFill: (uuid: string, e: MouseEvent) => void
  onChange: (item: VaultItem) => void
  onSave: () => void
  error: string | null
}) {
  return (
    <div className="flex flex-col gap-1 p-3">
      {!props.editing && props.uuid && props.canFill && (
        <button
          type="button"
          onClick={(e) => props.onFill(props.uuid as string, e)}
          className="mb-2 self-start rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background active:scale-95"
        >
          Fill on this page
        </button>
      )}
      {FIELDS[props.item.kind].map((spec) =>
        props.editing ? (
          <EditField key={spec.key} spec={spec} item={props.item} onChange={props.onChange} />
        ) : spec.toggle ? null : (
          <ViewField key={spec.key} spec={spec} value={fieldText(props.item, spec.key)} />
        )
      )}
      {!props.editing &&
        (props.item.kind === 'login' || props.item.kind === 'authenticator') &&
        props.item.totpSecret && <TotpCode secret={props.item.totpSecret} />}
      {props.editing && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={props.onSave}
            className="rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background active:scale-95"
          >
            Save
          </button>
        </div>
      )}
      {props.error && (
        <p role="status" className="pt-2 text-meta text-text-secondary">
          {props.error}
        </p>
      )}
    </div>
  )
}
