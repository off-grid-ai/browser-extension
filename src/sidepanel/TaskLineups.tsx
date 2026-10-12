// The models Web Use and Computer Use run together, as Off Grid AI Desktop's Models screen shows
// them: one row per role, saying what it does, which model fills it and where it runs. The lineups
// come from the desktop as they are (shared/gateway/task-roles.ts); a change asks the desktop's one
// role setter. Nothing here decides a role.

import type { TaskLineup, TaskRoleSlot, TaskRolesView } from '@shared/gateway/task-roles'
import type { TasksSettings } from '@shared/bridge/settings'
import { roleOptions } from '@shared/desktop/settings-options'
import { Select } from './ui'

export function TaskLineups(props: {
  readonly view: TaskRolesView
  readonly settings: TasksSettings | null | undefined
  readonly busy: boolean
  readonly onChoose: (lineup: TaskLineup, slot: TaskRoleSlot, modelId: string) => void
}) {
  return (
    <div className="flex flex-col gap-3 px-3 pt-1">
      {props.view.tasks.map((lineup) => (
        <section key={lineup.task} aria-label={lineup.taskLabel} className="flex flex-col gap-1.5">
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
          {lineup.slots.map((slot) => (
            <div key={slot.role} className="rounded-md border border-border bg-surface/40 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-label uppercase tracking-wider text-text-muted">
                  {slot.label}
                </span>
                <span className="text-label uppercase tracking-wider text-text-muted">
                  {slot.remote ? 'Remote' : 'On device'}
                </span>
              </div>
              <p className="text-meta text-text-muted">{slot.does}</p>
              <div className="mt-1">
                {slot.role === 'reasoner' || props.busy ? (
                  <span className="text-h3 text-text">{slot.modelName}</span>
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
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
