// OGAD's one three-dot busy state (desktop components/ui/loading-dots.tsx), shared by the
// panel and the popup. The wave is .og-dot in ui/motion.css.

export function LoadingDots({ size = 'medium' }: { readonly size?: 'small' | 'medium' }) {
  const dot = size === 'small' ? 'h-1 w-1' : 'h-1.5 w-1.5'
  return (
    <span className="inline-flex items-center gap-1 px-1" aria-hidden="true">
      <span className={`${dot} og-dot rounded-full bg-primary`} />
      <span className={`${dot} og-dot rounded-full bg-primary`} />
      <span className={`${dot} og-dot rounded-full bg-primary`} />
    </span>
  )
}
