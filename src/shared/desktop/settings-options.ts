// Display adapters only. Desktop owns every offered value and its availability.
import { IMAGE_SIZES, type ModelChoice, type TaskStrategyOption } from '../bridge/settings'

export const UPDATE_DESKTOP = 'Update Off Grid AI Desktop to change this'

export interface Option<T> {
  readonly value: T
  readonly label: string
  readonly disabled?: boolean
  readonly reason?: string
}

export function currentOnly<T extends string | number>(value: T): Option<T>[] {
  return [{ value, label: String(value), disabled: true, reason: UPDATE_DESKTOP }]
}

export function desktopOptions<T extends string | number>(
  values: readonly T[] | undefined,
  current: T,
  label: (value: T) => string = String
): Option<T>[] {
  return values === undefined
    ? currentOnly(current)
    : values.map((value) => ({ value, label: label(value) }))
}

export function modelOptions(
  choices: readonly ModelChoice[] | undefined,
  current: string
): Option<string>[] {
  return choices === undefined
    ? currentOnly(current)
    : choices.map((choice) => ({ value: choice.id, label: choice.label }))
}

const STRATEGY: Record<string, string> = {
  same_as_chat: 'Same as Chat',
  separate_specialist: 'Specialist',
  text_plus_specialist: 'Reasoning + Specialist',
  decision_plus_specialist: 'Decision + Reasoning + Specialist',
  decision_plus_reasoning: 'Decision + Reasoning'
}

export function strategyOptions(
  strategies: readonly TaskStrategyOption[] | undefined,
  current: string
): Option<string>[] {
  return strategies === undefined
    ? currentOnly(current)
    : strategies.map((strategy) => ({
        value: strategy.value,
        label: STRATEGY[strategy.value] ?? strategy.value,
        disabled: !strategy.available,
        ...(strategy.reasonIfNot ? { reason: strategy.reasonIfNot } : {})
      }))
}

export const IMAGE_SIZE_OPTIONS: readonly Option<number>[] = IMAGE_SIZES.map((value) => ({
  value,
  label: `${value} × ${value}`
}))

export function roleOptions(
  strategy: TaskStrategyOption | undefined,
  input: { role: 'decision' | 'grounding' | 'reasoner'; current: string }
): Option<string>[] {
  const options = modelOptions(strategy?.[input.role], input.current)
  return strategy?.available === false
    ? options.map((option) => ({
        ...option,
        disabled: true,
        ...(strategy.reasonIfNot ? { reason: strategy.reasonIfNot } : {})
      }))
    : options
}
