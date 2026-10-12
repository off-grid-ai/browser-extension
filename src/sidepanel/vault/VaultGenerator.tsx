// The password generator: random, pronounceable or passphrase, with strength, copy, and
// "Use on this page" to fill a sign-up form's new-password boxes.

import { useEffect, useId, useState, type MouseEvent } from 'react'
import { ArrowClockwise, Copy } from '@phosphor-icons/react'
import type { FillResult } from '@shared/messaging/contracts'
import {
  DEFAULT_PASSPHRASE,
  DEFAULT_RANDOM,
  MAX_LENGTH,
  MIN_LENGTH,
  type GeneratorSpec
} from '@shared/vault/generator-options'
import { IconButton } from '../IconButton'
import { rpc } from '../rpc'
import { besideTab } from '../useActiveTab'
import { originForRequest } from '@shared/autofill/origin'
import { PillTabs, Row, Screen, Slider, TabPanel, Toggle } from '../ui'
import { vaultCall } from './useVault'
import { StrengthBar } from './VaultItemView'

type Mode = GeneratorSpec['mode']
const MODES: readonly { id: Mode; label: string }[] = [
  { id: 'random', label: 'Random' },
  { id: 'pronounceable', label: 'Say it' },
  { id: 'passphrase', label: 'Passphrase' }
]

function specFor(mode: Mode, length: number, flags: Record<string, boolean>): GeneratorSpec {
  if (mode === 'passphrase') {
    return {
      mode,
      ...DEFAULT_PASSPHRASE,
      words: Math.max(3, Math.round(length / 5)),
      capitalize: flags.upper ?? false,
      includeNumber: flags.digits ?? false
    }
  }
  if (mode === 'pronounceable') {
    return { mode, length, upper: flags.upper ?? true, lower: true }
  }
  return { mode, ...DEFAULT_RANDOM, length, ...flags }
}

export function VaultGenerator(props: { readonly onBack: () => void }) {
  const [mode, setMode] = useState<Mode>('random')
  const tabsId = useId()
  const [length, setLength] = useState(DEFAULT_RANDOM.length)
  const [flags, setFlags] = useState<Record<string, boolean>>({
    upper: true,
    lower: true,
    digits: true,
    symbols: true,
    avoidAmbiguous: false
  })
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    setPassword('')
    void vaultCall({ type: 'generatePassword', spec: specFor(mode, length, flags) }).then((r) => {
      if (!current) {
        return
      }
      setPassword(r?.type === 'password' ? r.password : '')
      setNotice(
        r?.type === 'password' ? null : 'Unlock the vault in Desktop to generate a password.'
      )
    })
    return () => {
      current = false
    }
  }, [mode, length, flags, revision])
  const update = (next: { mode?: Mode; length?: number; flags?: Record<string, boolean> }) => {
    setMode(next.mode ?? mode)
    setLength(next.length ?? length)
    setFlags(next.flags ?? flags)
  }

  const fillHere = async (e: MouseEvent) => {
    const tab = await besideTab()
    const origin = originForRequest(tab?.url ?? '')
    if (tab?.id === undefined || !origin) {
      setNotice('This page cannot be filled.')
      return
    }
    const r = await rpc<FillResult>({
      type: 'vault.fillPassword',
      tabId: tab.id,
      origin,
      password,
      isTrusted: e.isTrusted
    })
    setNotice(
      r?.ok
        ? 'Filled into the new-password fields. Save the login after you sign up.'
        : (r?.reason ?? 'Not filled.')
    )
  }

  return (
    <Screen title="Password generator" onBack={props.onBack}>
      <div className="flex flex-col gap-3 p-3">
        <div className="flex items-center gap-1 rounded-md border border-border-light bg-surface p-2">
          <output
            aria-label="Generated password"
            className="min-w-0 flex-1 break-all text-h3 text-text"
          >
            {password}
          </output>
          <IconButton label="Regenerate" onClick={() => setRevision((n) => n + 1)}>
            <ArrowClockwise size={15} />
          </IconButton>
          <IconButton
            label="Copy password"
            onClick={() => void navigator.clipboard.writeText(password)}
          >
            <Copy size={15} />
          </IconButton>
        </div>
        <StrengthBar password={password} />
        <button
          type="button"
          disabled={!password}
          onClick={(e) => void fillHere(e)}
          className="self-start rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background active:scale-95"
        >
          Use on this page
        </button>
        {notice && (
          <p role="status" className="text-meta text-text-secondary">
            {notice}
          </p>
        )}
        <PillTabs
          label="Generator mode"
          idBase={tabsId}
          tabs={MODES}
          value={mode}
          onChange={(m) => update({ mode: m })}
        />
        <TabPanel idBase={tabsId} value={mode}>
          <Slider
            label={mode === 'passphrase' ? 'Words (x5)' : 'Length'}
            min={MIN_LENGTH < 8 ? 8 : MIN_LENGTH}
            max={Math.min(MAX_LENGTH, 64)}
            step={1}
            value={length}
            onChange={(l) => update({ length: l })}
          />
          {mode === 'random' &&
            (['upper', 'lower', 'digits', 'symbols', 'avoidAmbiguous'] as const).map((key) => (
              <Row key={key} label={LABELS[key]}>
                <Toggle
                  label={LABELS[key]}
                  checked={flags[key] ?? false}
                  onChange={(v) => update({ flags: { ...flags, [key]: v } })}
                />
              </Row>
            ))}
        </TabPanel>
      </div>
    </Screen>
  )
}

const LABELS: Record<'upper' | 'lower' | 'digits' | 'symbols' | 'avoidAmbiguous', string> = {
  upper: 'A-Z',
  lower: 'a-z',
  digits: '0-9',
  symbols: '!@#$',
  avoidAmbiguous: 'Avoid look-alikes (l, 1, O, 0)'
}
