// The task models' lineups and roles, as Off Grid AI Desktop builds them (its shared
// task-roles-view.ts), included in sealed models.inventory responses. The panel uses the
// supplied roles and labels. Older saved UI fixtures can omit this view.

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
