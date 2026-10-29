// Security check: the desktop's audit of weak, reused and old passwords, LastPass's
// "security dashboard". The desktop computes it; passwords never come to the panel for this.

import { useEffect, useState } from 'react'
import type { AuditResponse, ItemSummary } from '@shared/vault/protocol'
import { motion } from 'motion/react'
import { CaretRight } from '@phosphor-icons/react'
import { Meter, MeterIndicator, MeterTrack } from '@offgrid/operator-ui/operator/coss/meter'
import { AnimatedNumber } from '@offgrid/operator-ui/operator/motion/animated-number'
import { Screen, SectionLabel } from '../ui'
import { Group, TAP, useArrive } from '../alive-controls'
import { CardsSkeleton, Working } from '../alive-states'
import { vaultCall } from './useVault'

export function VaultSecurity(props: {
  readonly onBack: () => void
  readonly onOpen: (uuid: string) => void
}) {
  const [audit, setAudit] = useState<AuditResponse | null>(null)
  const [names, setNames] = useState<Record<string, ItemSummary>>({})
  const [error, setError] = useState<string | null>(null)
  const arrive = useArrive()

  useEffect(() => {
    void Promise.all([
      vaultCall({ type: 'audit' }),
      vaultCall({ type: 'list', kind: 'login' })
    ]).then(([a, list]) => {
      if (a?.type !== 'audit') {
        setError('The security check is not available right now.')
        return
      }
      setAudit(a)
      if (list?.type === 'items') {
        setNames(Object.fromEntries(list.entries.map((e) => [e.uuid, e])))
      }
    })
  }, [])

  const row = (uuid: string, index: number) => (
    <motion.li key={uuid} {...arrive(index)}>
      <motion.button
        type="button"
        whileTap={TAP}
        onClick={() => props.onOpen(uuid)}
        className="group flex w-full items-center rounded-md px-2 py-1.5 text-left text-h3 text-text-secondary transition-colors duration-300 hover:bg-surface-light hover:text-text"
      >
        <span className="min-w-0 flex-1">
          {names[uuid]?.title ?? 'Unnamed'}
          <span className="ml-2 text-meta text-text-muted">{names[uuid]?.subtitle}</span>
        </span>
        <CaretRight
          size={12}
          aria-hidden="true"
          className="shrink-0 -translate-x-1 text-text-muted opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0 group-hover:opacity-100"
        />
      </motion.button>
    </motion.li>
  )

  return (
    <Screen title="Security check" onBack={props.onBack}>
      {!audit ? (
        error ? (
          <p className="p-3 text-meta text-text-muted">{error}</p>
        ) : (
          <div aria-busy="true" className="p-3">
            <Working className="pb-3">Checking</Working>
            <CardsSkeleton cards={2} />
          </div>
        )
      ) : (
        <div className="p-3">
          <div className="flex items-baseline gap-2">
            {/* The number rolls up to the score; the label is the score itself. */}
            <span
              aria-label="Security score"
              className="text-[40px] font-light text-primary drop-shadow-[0_0_18px_rgb(var(--og-rgb-primary)/0.45)]"
            >
              <AnimatedNumber value={audit.score} springOptions={{ bounce: 0, duration: 1200 }} />
            </span>
            <span className="text-meta text-text-muted">of 100</span>
          </div>
          <Meter value={audit.score} max={100} aria-hidden="true" className="mb-2 gap-0">
            <MeterTrack className="h-1 rounded-full bg-surface-hover">
              <MeterIndicator className="rounded-full bg-primary shadow-[0_0_10px_rgb(var(--og-rgb-primary)/0.6)] duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)]" />
            </MeterTrack>
          </Meter>
          <p className="text-meta text-text-muted">
            {audit.weak.length} weak, {audit.reused.length} reused{' '}
            {audit.reused.length === 1 ? 'group' : 'groups'}, {audit.old.length} not changed in a
            year.
          </p>
          {audit.weak.length > 0 && (
            <Group index={1}>
              <SectionLabel>Weak passwords</SectionLabel>
              <ul>{audit.weak.map(row)}</ul>
            </Group>
          )}
          {audit.reused.map((group, i) => (
            <Group key={group.join()} index={i + 2}>
              <SectionLabel>Same password, group {i + 1}</SectionLabel>
              <ul>{group.map(row)}</ul>
            </Group>
          ))}
          {audit.old.length > 0 && (
            <Group index={audit.reused.length + 2}>
              <SectionLabel>Old passwords</SectionLabel>
              <ul>{audit.old.map(row)}</ul>
            </Group>
          )}
        </div>
      )}
    </Screen>
  )
}
