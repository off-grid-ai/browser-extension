// Loading, empty, search and sticky-header states the panel's secondary screens share, from the
// Off Grid component library with the extension's token classes (see alive-controls.tsx).

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { MagnifyingGlass } from '@phosphor-icons/react'
import { Skeleton } from '@offgrid/operator-ui/operator/coss/skeleton'
import { TextShimmer } from '@offgrid/operator-ui/operator/text-shimmer'
import { Empty, EmptyDescription, EmptyHeader } from '@offgrid/operator-ui/operator/coss/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput
} from '@offgrid/operator-ui/operator/coss/input-group'
import { useArrive } from './alive-controls'

const SHIMMER =
  '[--base-color:rgb(var(--og-rgb-text-muted))] [--base-gradient-color:rgb(var(--og-rgb-text))]'

/** Work in progress, said in its own shimmering words; marks the region busy. */
export function Working(props: { readonly children: string; readonly className?: string }) {
  return (
    <div aria-busy="true" className={props.className ?? 'pt-4'}>
      <TextShimmer as="p" duration={1.6} className={`text-meta ${SHIMMER}`}>
        {props.children}
      </TextShimmer>
    </div>
  )
}

const BONE =
  '[--color-muted:rgb(var(--og-rgb-text)/0.07)] [--color-white:rgb(var(--og-rgb-background))] animate-pulse rounded-md'

/** Placeholder rows shaped like the settings rows about to arrive. */
export function RowsSkeleton(props: { readonly rows?: number }) {
  return (
    <div aria-hidden="true" className="pt-2">
      {Array.from({ length: props.rows ?? 4 }, (_, i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-3 border-b border-border/70 py-2.5"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className={`${BONE} h-3 w-2/5`} />
            <Skeleton className={`${BONE} h-2.5 w-3/5`} />
          </div>
          <Skeleton className={`${BONE} h-5 w-9 rounded-full`} />
        </div>
      ))}
    </div>
  )
}

/** Placeholder cards shaped like model or vault rows. */
export function CardsSkeleton(props: { readonly cards?: number; readonly className?: string }) {
  return (
    <div aria-hidden="true" className={props.className ?? 'flex flex-col gap-2'}>
      {Array.from({ length: props.cards ?? 3 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-md border border-border p-3">
          <Skeleton className={`${BONE} h-3 w-1/2`} />
          <Skeleton className={`${BONE} h-2.5 w-1/3`} />
          <Skeleton className={`${BONE} mt-1 h-5 w-12`} />
        </div>
      ))}
    </div>
  )
}

/** Placeholder thin rows shaped like chat history or vault rows: a glyph and a title. */
export function ListSkeleton(props: { readonly rows?: number; readonly className?: string }) {
  return (
    <div aria-hidden="true" className={props.className ?? 'flex flex-col gap-1 pt-2'}>
      {Array.from({ length: props.rows ?? 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-2 px-2 py-1.5">
          <Skeleton className={`${BONE} size-4 shrink-0`} />
          <Skeleton className={`${BONE} h-3 ${i % 2 ? 'w-1/2' : 'w-3/4'}`} />
        </div>
      ))}
    </div>
  )
}

/** A placeholder for one trailing control (a select, a field) whose options are on their way. */
export function ControlSkeleton(props: { readonly label: string }) {
  return (
    <span role="status" aria-busy="true" aria-label={props.label} className="inline-flex">
      <Skeleton className={`${BONE} h-7 w-28`} />
    </span>
  )
}

/**
 * A header that stays put while the screen scrolls under it. Glass over the living background,
 * and a hairline appears only once content is actually passing beneath.
 */
export function StickyBar(props: { readonly className?: string; readonly children: ReactNode }) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const node = sentinel.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      return undefined
    }
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry?.isIntersecting))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <div ref={sentinel} aria-hidden="true" className="h-px" />
      <div
        data-stuck={stuck || undefined}
        className={`sticky top-0 z-10 border-b border-transparent bg-background/55 backdrop-blur-md transition-[border-color,box-shadow] duration-300 data-stuck:border-border data-stuck:shadow-[0_8px_24px_-16px_rgb(0_0_0/0.6)] ${props.className ?? ''}`}
      >
        {props.children}
      </div>
    </>
  )
}

const SEARCH =
  'group h-auto border-border-light bg-surface/60 text-h3 text-text shadow-none backdrop-blur-md transition-[border-color,box-shadow] duration-300 hover:border-text-disabled has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_3px_rgb(var(--og-rgb-primary)/0.1),0_0_20px_-8px_rgb(var(--og-rgb-primary)/0.55)] has-[input:focus-visible]:ring-0 [&_input]:h-8 [&_input]:leading-8 [&_input]:text-h3 [&_input]:placeholder:text-text-disabled'

/** The library's search field: the lens lights and leans in while you type. */
export function SearchField(props: {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly className?: string
}) {
  return (
    <InputGroup className={`${SEARCH} ${props.className ?? ''}`}>
      <InputGroupAddon className="text-text-muted transition-[color,transform] duration-300 group-has-[input:focus-visible]:-rotate-12 group-has-[input:focus-visible]:scale-110 group-has-[input:focus-visible]:text-primary">
        <MagnifyingGlass size={14} />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={props.label}
        value={props.value}
        onChange={(event: ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value)}
        placeholder={props.label}
      />
    </InputGroup>
  )
}

/** A calm empty state: what is missing and where to get it, rising into place. */
export function EmptyNote(props: { readonly icon?: ReactNode; readonly children: ReactNode }) {
  const arrive = useArrive()
  return (
    <motion.div {...arrive()}>
      <Empty className="gap-2 px-2 py-5 md:py-5">
        <EmptyHeader className="gap-2">
          {props.icon && (
            <span className="mb-1 grid size-7 place-items-center rounded-full border border-border-light bg-surface/60 text-text-muted shadow-[0_0_24px_-10px_rgb(var(--og-rgb-primary)/0.7)]">
              {props.icon}
            </span>
          )}
          <EmptyDescription className="text-meta leading-snug text-text-muted">
            {props.children}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </motion.div>
  )
}
