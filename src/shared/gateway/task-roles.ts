// The task models' lineups and roles, as Off Grid AI Desktop builds them (its shared
// task-roles-view.ts) and serves them at GET /v1/models/task-roles. The panel shows them as they
// come: nothing here decides a role or a label. Absent from a desktop older than that route.

export type TaskKind = 'computer_use' | 'web_use'
export type TaskRole = 'reasoner' | 'decision' | 'grounding_specialist'

export interface TaskRoleSlot {
  readonly role: TaskRole
  readonly label: string
  readonly does: string
  readonly modelId: string
  readonly modelName: string
  readonly remote: boolean
}

export interface TaskLineup {
  readonly task: TaskKind
  readonly taskLabel: string
  readonly strategyLabel: string
  readonly slots: readonly TaskRoleSlot[]
}

export interface TaskRolesView {
  readonly tasks: readonly TaskLineup[]
  /** Per model id, what it does in the tasks, for its card. */
  readonly badges: Readonly<Record<string, string>>
}

const ROLES: readonly TaskRole[] = ['reasoner', 'decision', 'grounding_specialist']
const str = (v: unknown): v is string => typeof v === 'string'

function slot(raw: unknown): TaskRoleSlot | null {
  const s = (raw ?? {}) as Record<string, unknown>
  return ROLES.includes(s.role as TaskRole) &&
    str(s.label) &&
    str(s.does) &&
    str(s.modelId) &&
    str(s.modelName)
    ? {
        role: s.role as TaskRole,
        label: s.label,
        does: s.does,
        modelId: s.modelId,
        modelName: s.modelName,
        remote: s.remote === true
      }
    : null
}

/** The desktop's view, keeping only well-formed parts. */
export function parseTaskRoles(body: string): TaskRolesView {
  const parsed = JSON.parse(body) as { tasks?: unknown; badges?: unknown }
  if (!Array.isArray(parsed.tasks)) {
    throw new Error('No task roles.')
  }
  const tasks = parsed.tasks.flatMap((raw): TaskLineup[] => {
    const t = (raw ?? {}) as Record<string, unknown>
    if ((t.task !== 'computer_use' && t.task !== 'web_use') || !str(t.taskLabel)) {
      return []
    }
    return [
      {
        task: t.task,
        taskLabel: t.taskLabel,
        strategyLabel: str(t.strategyLabel) ? t.strategyLabel : '',
        slots: (Array.isArray(t.slots) ? t.slots : []).flatMap((s) => slot(s) ?? [])
      }
    ]
  })
  const badges = Object.fromEntries(
    Object.entries((parsed.badges ?? {}) as Record<string, unknown>).filter(
      (entry): entry is [string, string] => str(entry[1])
    )
  )
  return { tasks, badges }
}
