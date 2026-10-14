// The models Web Use and Computer Use run together, as Off Grid AI Desktop's Models screen shows
// them: one row per role, saying what it does, which model fills it and where it runs. The lineups
// come from the desktop as they are (shared/gateway/task-roles.ts); a change asks the desktop's one
// role setter. Nothing here decides a role.

import type { TaskLineup, TaskRoleSlot, TaskRolesView } from '@shared/gateway/task-roles'
import type { TasksSettings } from '@shared/bridge/settings'
import { roleOptions } from '@shared/desktop/settings-options'
import { motion } from 'motion/react'
import { Select } from './ui'
import { useArrive } from './alive-controls'

export function TaskLineups(props: {
  readonly view: TaskRolesView
  readonly settings: TasksSettings | null | undefined
  readonly busy: boolean
  readonly onChoose: (lineup: TaskLineup, slot: TaskRoleSlot, modelId: string) => void
}) {
  const arrive = useArrive()
  return (
    <div className="flex flex-col gap-3 px-3 pt-1">
      {props.view.tasks.map((lineup, taskIndex) => (
        <motion.section
          key={lineup.task}
          aria-label={lineup.taskLabel}
          {...arrive(taskIndex)}
          className="flex flex-col gap-1.5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-label uppercase tracking-wider text-text-muted">
              {lineup.taskLabel}
            </span>
            <span className="text-meta text-text-muted">
              {lineup.slots.length > 1
                ? `${lineup.strategyLabel} · ${lineup.slots.length} models work together`
                : lineup.strategyLabel}
            </span>
          </div>
          {lineup.slots.length === 0 && (
            <p className="text-meta text-text-muted">{lineup.taskLabel} uses the Chat model.</p>
          )}
          {lineup.slots.length > 0 && (
            // One surface per task, a hairline between its roles: a thin row each.
            <div className="divide-y divide-border/70 overflow-hidden rounded-md border border-border bg-surface/40 backdrop-blur-sm">
              {lineup.slots.map((slot, slotIndex) => (
                <motion.div
                  key={slot.role}
                  {...arrive(taskIndex * 2 + slotIndex + 1)}
                  className="group flex items-center gap-2 px-3 py-2 transition-colors duration-300 hover:bg-surface/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-h3 text-text-secondary transition-colors duration-300 group-hover:text-text">
                        {slot.label}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-border-light px-1.5 text-label text-text-muted">
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full ${slot.remote ? 'bg-text-muted' : 'bg-primary shadow-[0_0_8px_rgb(var(--og-rgb-primary)/0.8)]'}`}
                        />
                        {slot.remote ? 'Remote' : 'On device'}
                      </span>
                    </div>
                    <p title={slot.does} className="truncate text-meta text-text-muted">
                      {slot.does}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {slot.role === 'reasoner' || props.busy ? (
                      <span className="block max-w-[180px] truncate text-meta text-text">
                        {slot.modelName}
                      </span>
                    ) : (
                      <Select<string>
                        label={`${lineup.taskLabel} ${slot.label}`}
                        value={slot.modelId}
                        options={roleOptions(
                          props.settings?.strategies?.find(
                            (strategy) =>
                              strategy.value ===
                              props.settings?.[lineup.task === 'web_use' ? 'web' : 'computer']
                                .modelStrategy
                          ),
                          {
                            role: slot.role === 'grounding_specialist' ? 'grounding' : slot.role,
                            current: slot.modelId
                          }
                        )}
                        onChange={(modelId) => props.onChoose(lineup, slot, modelId)}
                      />
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </motion.section>
      ))}
    </div>
  )
}
