// The password generator: random, pronounceable or passphrase, with strength, copy, and
// "Use on this page" to fill a sign-up form's new-password boxes.

import { useEffect, useId, useState, type MouseEvent } from 'react'
import { ArrowClockwise } from '@phosphor-icons/react'
import { motion, useReducedMotion } from 'motion/react'
import type { FillResult } from '@shared/messaging/contracts'
import {
  DEFAULT_RANDOM,
  MAX_LENGTH,
  MAX_WORDS,
  MIN_LENGTH,
  specFor,
  type GeneratorSpec
} from '@shared/vault/generator-options'
import { IconButton } from '../IconButton'
import { rpc } from '../rpc'
import { besideTab } from '../useActiveTab'
import { originForRequest } from '@shared/autofill/origin'
import { PillTabs, Screen, TabPanel } from '../ui'
import { EASE, Row, Slider, StatusLine, TAP, Toggle } from '../alive-controls'
import { vaultCall } from './useVault'
import { CopyButton, StrengthBar } from './VaultBits'

type Mode = GeneratorSpec['mode']
const MODES: readonly { id: Mode; label: string }[] = [
  { id: 'random', label: 'Random' },
  { id: 'pronounceable', label: 'Say it' },
  { id: 'passphrase', label: 'Passphrase' }
]

export function VaultGenerator(props: {
  readonly onBack: () => void
  /** Start a login with this password. */
  readonly onSave: (password: string) => void
}) {
  const reduced = useReducedMotion()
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
        <div className="flex items-center gap-1 rounded-md border border-border-light bg-surface/70 p-2 shadow-[0_0_30px_-18px_rgb(var(--og-rgb-primary)/0.8)] backdrop-blur-sm">
          <output
            aria-label="Generated password"
            className="min-w-0 flex-1 break-all text-h3 text-text"
          >
            {/* Each new password resolves in place, out of a blur. */}
            <motion.span
              key={password}
              className="inline-block"
              {...(reduced
                ? {}
                : {
                    initial: { opacity: 0, filter: 'blur(6px)' },
                    animate: { opacity: 1, filter: 'blur(0px)' },
                    transition: { duration: 0.35, ease: EASE }
                  })}
            >
              {password}
            </motion.span>
          </output>
          <IconButton label="Regenerate" onClick={() => setRevision((n) => n + 1)}>
            <motion.span
              className="flex"
              animate={reduced ? {} : { rotate: revision * 360 }}
              transition={{ type: 'spring', stiffness: 160, damping: 18 }}
            >
              <ArrowClockwise size={15} />
            </motion.span>
          </IconButton>
          <CopyButton
            label="Copy password"
            size={15}
            onCopy={() => void navigator.clipboard.writeText(password)}
          />
        </div>
        <StrengthBar password={password} />
        <div className="flex flex-wrap gap-2">
          <motion.button
            type="button"
            disabled={!password}
            {...(password ? { whileTap: TAP } : {})}
            onClick={(e) => void fillHere(e)}
            className="self-start rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-[opacity,box-shadow] duration-300 enabled:hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)] disabled:opacity-50"
          >
            Use on this page
          </motion.button>
          <motion.button
            type="button"
            disabled={!password}
            {...(password ? { whileTap: TAP } : {})}
            onClick={() => props.onSave(password)}
            className="rounded-md border border-border-light px-3 py-1.5 text-meta text-text transition-colors duration-300 enabled:hover:border-primary disabled:opacity-50"
          >
            Save as login
          </motion.button>
        </div>
        <StatusLine text={notice} className="text-meta text-text-secondary" />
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
            min={MIN_LENGTH}
            max={mode === 'passphrase' ? MAX_WORDS * 5 : MAX_LENGTH}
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
