// The models Web Use and Computer Use run together, as Off Grid AI Desktop's Models screen shows
// them: one row per role, saying what it does, which model fills it and where it runs. The lineups
// come from the desktop as they are (shared/gateway/task-roles.ts); a change asks the desktop's one
// role setter. Nothing here decides a role.

import type { TaskLineup, TaskRoleSlot, TaskRolesView } from '@shared/gateway/task-roles'
import type { ModelCard } from '@shared/gateway/model-cards'
import { Select } from './ui'

/** The installed or remote models that can take a slot, and the one in it now. */
function choices(slot: TaskRoleSlot, cards: readonly ModelCard[]) {
  const decision = slot.role === 'decision'
  // By role, local and remote alike: the desktop tags a decision model 'Decision' either way.
  const fit = cards.filter((c) => c.tags.includes('Decision') === decision)
  const list = fit.map((c) => ({ value: c.id, label: c.name }))
  return list.some((o) => o.value === slot.modelId)
    ? list
    : [...list, { value: slot.modelId, label: slot.modelName }]
}

export function TaskLineups(props: {
  readonly view: TaskRolesView
  readonly cards: readonly ModelCard[]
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
                    options={choices(slot, props.cards)}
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
