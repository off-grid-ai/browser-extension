// The controls and motion the panel's secondary screens (Settings, Models, Vault) share, built
// from the Off Grid component library so every screen moves to one clock: the expo-out ease,
// a 0.4s base and 0.05s staggers. Same props as the `ui.tsx` controls they stand in for, so
// screens swap an import, not their wiring.
//
// The extension's Tailwind theme names its colours after the Off Grid tokens (text, surface,
// border), not the shadcn names (foreground, input, muted) the library's sourced components
// use, so each one is given the token classes it needs here.

import type { ReactNode } from 'react'
import { motion, useReducedMotion, type MotionProps } from 'motion/react'
import { Switch } from '@offgrid/operator-ui/operator/animate/switch'
import ElasticSlider from '@offgrid/operator-ui/operator/bits/elastic-slider'
import { AnimatedNumber } from '@offgrid/operator-ui/operator/motion/animated-number'
import { Segmented } from '@offgrid/operator-ui/operator/segmented'
import {
  LiveStatus,
  SettingRow,
  StatePill,
  type StateTone
} from '@offgrid/operator-ui/operator/presence'

export const EASE = [0.16, 1, 0.3, 1] as const
export const BASE = 0.4
const STAGGER = 0.05
/** Press gives way and springs back. */
export const TAP = { scale: 0.97 } as const

/** Arrival for the nth item of a group: rises out of a soft blur, a beat after its neighbour. */
export function useArrive(): (index?: number) => MotionProps {
  const reduced = useReducedMotion()
  return (index = 0) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 8, filter: 'blur(4px)' },
          animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
          transition: { duration: BASE, ease: EASE, delay: Math.min(index, 10) * STAGGER }
        }
}

/** One group of a screen. Arrives once as it scrolls into view, after the groups above it. */
export function Group(props: {
  readonly index?: number
  readonly className?: string
  readonly children: ReactNode
}) {
  const reduced = useReducedMotion()
  const animate = !reduced && typeof IntersectionObserver !== 'undefined'
  return (
    <motion.section
      className={props.className}
      {...(animate && {
        initial: { opacity: 0, y: 12, filter: 'blur(6px)' },
        whileInView: { opacity: 1, y: 0, filter: 'blur(0px)' },
        viewport: { once: true, margin: '0px 0px -6% 0px' },
        transition: { duration: 0.5, ease: EASE, delay: Math.min(props.index ?? 0, 6) * STAGGER }
      })}
    >
      {props.children}
    </motion.section>
  )
}

/** The library's SettingRow: title and description on the left, the control on the right. */
export function Row(props: {
  readonly label: string
  readonly hint?: string
  readonly icon?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <SettingRow
      className="gap-3 border-b border-border/70 py-2.5 [&>span:first-child]:text-text-muted [&>span:first-child]:group-hover:text-text"
      {...(props.icon ? { icon: props.icon } : {})}
      title={
        <span className="text-h3 text-text-secondary transition-colors duration-300 group-hover:text-text">
          {props.label}
        </span>
      }
      {...(props.hint
        ? {
            description: (
              <span className="text-meta leading-snug text-text-muted">{props.hint}</span>
            )
          }
        : {})}
    >
      <div className="shrink-0">{props.children}</div>
    </SettingRow>
  )
}

const PILL =
  'border-border-light bg-surface/60 text-text-secondary backdrop-blur-sm data-[tone=on]:border-primary/40 data-[tone=on]:text-primary [&>span:first-child]:data-[tone=busy]:bg-text-muted [&>span:first-child]:data-[tone=off]:bg-text-disabled'

/** The library's StatePill: its dot and label glide from one state to the next. */
export function Pill(props: { readonly tone: StateTone; readonly label: string }) {
  return <StatePill tone={props.tone} label={props.label} className={PILL} />
}

const SWITCH =
  'h-5 w-9 cursor-pointer data-[unchecked]:bg-surface-hover data-[checked]:shadow-[0_0_14px_-2px_rgb(var(--og-rgb-primary)/0.65)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 [&_[data-slot=switch-thumb]]:bg-text-secondary data-[checked]:[&_[data-slot=switch-thumb]]:bg-background'

/** The library's switch: the thumb stretches under the press and springs across. */
export function Toggle(props: {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (value: boolean) => void
  readonly disabled?: boolean
}) {
  return (
    <Switch
      aria-label={props.label}
      checked={props.checked}
      onCheckedChange={(checked: boolean) => props.onChange(checked)}
      className={SWITCH}
      {...(props.disabled ? { disabled: true } : {})}
    />
  )
}

const decimalsOf = (step: number) => (String(step).split('.')[1] ?? '').length

const SLIDER =
  'w-full! [&>p]:hidden [&>div]:gap-3 [&_[data-slot=elastic-slider]]:py-2 [&_div:has(>[data-slot=elastic-slider-indicator])]:bg-surface-hover'

/** A value you can feel: drag past either end and the track stretches, the number rolls. */
export function Slider(props: {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly onChange: (value: number) => void
  readonly hint?: string
}) {
  const decimals = decimalsOf(props.step)
  const format = (value: number) => value.toFixed(decimals)
  const end = (value: number) => (
    <span className="text-label tabular-nums text-text-disabled">{format(value)}</span>
  )
  return (
    <div className="group border-b border-border/70 pt-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-h3 text-text-secondary transition-colors duration-300 group-hover:text-text">
          {props.label}
        </span>
        <span className="text-meta text-text-muted">
          <AnimatedNumber value={props.value} decimals={decimals} className="text-text" />
          {props.hint ? ` · ${props.hint}` : ''}
        </span>
      </div>
      <div className="overflow-x-clip px-6">
        <ElasticSlider
          aria-label={props.label}
          value={props.value}
          startingValue={props.min}
          maxValue={props.max}
          isStepped
          stepSize={props.step}
          formatValue={format}
          onValueChange={(value: number) => props.onChange(Number(value.toFixed(decimals)))}
          leftIcon={end(props.min)}
          rightIcon={end(props.max)}
          className={SLIDER}
        />
      </div>
    </div>
  )
}

const CHOICE =
  '[&_[role=radio]]:text-text-muted [&_[role=radio]:hover]:text-text [&_[role=radio][data-checked]]:text-text'

/** A few exclusive options with one highlight gliding between them. */
export function Choice<T extends string>(props: {
  readonly label: string
  readonly value: T
  readonly options: readonly { readonly id: T; readonly label: string }[]
  readonly onChange: (value: T) => void
}) {
  return (
    <Segmented
      size="sm"
      label={props.label}
      value={props.value}
      options={props.options}
      onValueChange={props.onChange}
      className={CHOICE}
    />
  )
}

/**
 * A result line that cross-fades as it changes (the library's LiveStatus, `role=status`, which
 * the conductor pulses). Absent while there is nothing to say, as before.
 */
export function StatusLine(props: { readonly text: string | null; readonly className?: string }) {
  if (!props.text) {
    return null
  }
  return (
    <LiveStatus className={props.className ?? 'pt-2 text-meta leading-relaxed text-text-secondary'}>
      {props.text}
    </LiveStatus>
  )
}
