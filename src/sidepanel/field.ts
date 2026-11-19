// The panel's own field and button looks, shared by every screen that draws one, so a text box or
// a button on one screen matches the next. Tokens only (tailwind classes over the theme).

/** A text box: input or textarea. */
export const FIELD =
  'w-full rounded-md border border-border-light bg-surface/60 px-2 py-1.5 text-h3 text-text backdrop-blur-sm transition-colors placeholder:text-text-disabled hover:border-text-disabled focus:border-primary focus:outline-none'

/** Faded only when it cannot be pressed at all: a running action shows as loading, not off. */
const OFF = '[&:disabled:not([data-loading])]:opacity-40'

/** Off, the primary goes grey with readable text: faded emerald under dark text can't be read in dark mode. */
const PRIMARY_OFF =
  '[&:disabled:not([data-loading])]:bg-border-light [&:disabled:not([data-loading])]:text-text-secondary'

/** The one primary action on a screen: emerald, no glow. Only one at a time. */
export const PRIMARY_BUTTON = `rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-colors hover:bg-primary-dark ${PRIMARY_OFF}`

/** Every other action beside it. */
export const SECONDARY_BUTTON = `rounded-md border border-border-light px-3 py-1.5 text-meta text-text-secondary transition-colors hover:border-text-disabled hover:text-text ${OFF}`
