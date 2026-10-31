// The panel's own field and button looks, shared by every screen that draws one, so a text box or
// a button on one screen matches the next. Tokens only (tailwind classes over the theme).

/** A text box: input or textarea. */
export const FIELD =
  'w-full rounded-md border border-border-light bg-surface/60 px-2 py-1.5 text-h3 text-text backdrop-blur-sm transition-colors placeholder:text-text-disabled hover:border-text-disabled focus:border-primary focus:outline-none'

/** The one primary action on a screen: emerald. Only one at a time. */
export const PRIMARY_BUTTON =
  'rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)] disabled:opacity-40'

/** Every other action beside it. */
export const SECONDARY_BUTTON =
  'rounded-md border border-border-light px-3 py-1.5 text-meta text-text-secondary transition-colors hover:border-text-disabled hover:text-text disabled:opacity-40'
