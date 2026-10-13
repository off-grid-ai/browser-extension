// Small live pieces the vault screens share: a copy button that answers with a check, the
// password strength meter, and the authenticator code with its countdown.
//
// None of these changes how a value is fetched, shown or copied: the caller still decides what
// is copied, and nothing here renders a secret anywhere it was not already shown.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Copy } from '@phosphor-icons/react'
import { Meter, MeterIndicator, MeterTrack } from '@offgrid/operator-ui/operator/coss/meter'
import {
  Progress,
  ProgressIndicator,
  ProgressTrack
} from '@offgrid/operator-ui/operator/coss/progress'
import { AnimatedNumber } from '@offgrid/operator-ui/operator/motion/animated-number'
import { TextMorph } from '@offgrid/operator-ui/operator/motion/text-morph'
import type { Strength } from '@shared/vault/types'
import { IconButton } from '../IconButton'
import { EASE } from '../alive-controls'
import { vaultCall } from './useVault'

const ICON_SPRING = { type: 'spring', stiffness: 500, damping: 28 } as const

/** An icon that turns as it swaps, so a state change reads as movement. */
export function SwapIcon(props: { readonly id: string; readonly children: ReactNode }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={props.id}
        initial={{ opacity: 0, scale: 0.5, rotate: -30 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        exit={{ opacity: 0, scale: 0.5, rotate: 30 }}
        transition={ICON_SPRING}
        className="flex"
      >
        {props.children}
      </motion.span>
    </AnimatePresence>
  )
}

/** Copy with the same name and the same action; the icon becomes a check for a moment. */
export function CopyButton(props: {
  readonly label: string
  readonly size?: number
  readonly onCopy: () => void
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <IconButton
      label={props.label}
      onClick={() => {
        props.onCopy()
        setCopied(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), 1200)
      }}
    >
      <SwapIcon id={copied ? 'copied' : 'copy'}>
        {copied ? (
          <Check size={props.size ?? 14} weight="bold" className="text-primary" />
        ) : (
          <Copy size={props.size ?? 14} />
        )}
      </SwapIcon>
    </IconButton>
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
    <motion.span
      initial={{ opacity: 0, filter: 'blur(3px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      transition={{ duration: 0.3, ease: EASE }}
      className="flex items-center gap-2"
    >
      <Meter
        value={s.score}
        min={0}
        max={4}
        aria-label={`Strength: ${s.label}`}
        className="flex-1 gap-0"
      >
        <MeterTrack className="h-1 rounded-full bg-surface-hover">
          <MeterIndicator className="rounded-full bg-primary shadow-[0_0_10px_rgb(var(--og-rgb-primary)/0.6)] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]" />
        </MeterTrack>
      </Meter>
      <TextMorph as="span" className="text-meta text-text-muted">
        {s.label}
      </TextMorph>
    </motion.span>
  )
}

export function TotpCode({ secret }: { secret: string }) {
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
  const left = Math.max(0, Math.ceil((code.expiresAt - now) / 1000))
  return (
    <div className="border-b border-border/70 py-2">
      <div className="text-label uppercase tracking-wider text-text-muted">Authenticator code</div>
      <div className="flex items-center gap-2">
        {/* The new code replaces the old one in place, rising out of a blur. */}
        <motion.span
          key={code.code}
          initial={{ opacity: 0, y: 4, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.4, ease: EASE }}
          className="text-h2 tracking-widest text-primary"
        >
          {code.code}
        </motion.span>
        <span className="text-meta text-text-muted">
          <AnimatedNumber value={left} />s
        </span>
        <CopyButton
          label="Copy code"
          onCopy={() => void navigator.clipboard.writeText(code.code)}
        />
      </div>
      <Progress value={Math.min(100, (left / 30) * 100)} aria-hidden="true" className="mt-1.5">
        <ProgressTrack className="h-0.5 bg-surface-hover">
          <ProgressIndicator className="bg-primary/70 duration-1000 ease-linear" />
        </ProgressTrack>
      </Progress>
    </div>
  )
}
