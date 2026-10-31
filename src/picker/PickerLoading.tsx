// The saved-logins picker while it asks the worker for the logins: rows shaped like the ones on
// their way, so the list settles rather than jumps when they land. The bones are the library's
// Skeleton; the picker page has no Tailwind, so PICKER_LOADING_CSS gives them their look.

import { Skeleton } from '@offgrid/operator-ui/operator/coss/skeleton'
import { PICKER_COPY } from '@shared/inline/picker'

/** The bones' look, in the picker's own units and its text colour, so it suits either theme. */
export const PICKER_LOADING_CSS = `
.bone { display: block; border-radius: 4px;
  background: color-mix(in srgb, currentColor 10%, transparent);
  animation: bone 1.4s ease-in-out infinite; }
.bone:not(.badge) { height: 0.7em; width: 60%; }
.bone.short { width: 35%; margin-bottom: 0.4em; }
/* The badge bone takes the real badge's size from INLINE_CSS, so the two never drift. */
.badge.bone { border-radius: 6px; margin: 0; }
.bonelines { flex: 1; }
@keyframes bone { 50% { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .bone { animation: none; } }
`

export function PickerLoading(props: { readonly rows?: number }) {
  return (
    <div className="picker" aria-busy="true">
      <div className="empty" role="status">
        {PICKER_COPY.loading}
      </div>
      <ul className="rows" aria-hidden="true">
        {Array.from({ length: props.rows ?? 2 }, (_, i) => (
          <li key={i} className="row">
            <Skeleton className="badge bone" />
            <span className="meta bonelines">
              <Skeleton className="bone short" />
              <Skeleton className="bone" />
            </span>
          </li>
        ))}
      </ul>
      <div className="foot">{PICKER_COPY.foot}</div>
    </div>
  )
}
