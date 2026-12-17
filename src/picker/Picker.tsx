// The saved-logins picker's view: a search box, the logins that match it, and the footer.
// Its rules (what matches, where the highlight moves, the words) are shared/inline/picker.ts.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CreditCard, MagnifyingGlass, X } from '@phosphor-icons/react'
import type { InlineAccount } from '@shared/inline/contracts'
import { moveHighlight, PICKER_COPY, searchAccounts, type PickerKind } from '@shared/inline/picker'
// The library icon button, as in the panel. Its module loads no stylesheet (the panel skin
// stays out of this frame); main.tsx's sheet draws it with the in-page tokens.
import { IconButton } from '@/sidepanel/IconButton'

export interface PickerProps {
  readonly kind?: PickerKind
  readonly accounts: readonly InlineAccount[]
  /** Fill this login. Resolves to why it was refused, or null once it is filled. */
  onFill(account: InlineAccount): Promise<string | null>
  onClose(): void
}

const rowId = (uuid: string) => `login-${uuid.replace(/[^A-Za-z0-9_-]/g, '_')}`

export function Picker({ kind = 'login', accounts, onFill, onClose }: PickerProps) {
  const copy = PICKER_COPY[kind]
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [refusal, setRefusal] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const shown = searchAccounts(accounts, query)
  const current = shown[Math.min(highlight, shown.length - 1)]

  useEffect(() => {
    // The content script focuses this frame only when the person asked for the list (key icon,
    // shortcut, ArrowDown); focus then goes on to the search box. Shown on a field's focus, the
    // frame must not take focus from the page's field, so it never focuses itself.
    const into = () => search.current?.focus()
    if (document.hasFocus()) {
      into()
    }
    window.addEventListener('focus', into)
    return () => window.removeEventListener('focus', into)
  }, [])

  useEffect(() => {
    document
      .getElementById(current ? rowId(current.uuid) : '')
      ?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const fill = (account: InlineAccount | undefined, trusted: boolean) => {
    if (!account || !trusted) {
      return
    }
    void onFill(account).then((why) => setRefusal(why ?? ''))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const next = moveHighlight(highlight, e.key, shown.length)
    if (next !== null) {
      e.preventDefault()
      setHighlight(next)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      fill(current, e.nativeEvent.isTrusted)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div className="picker">
      <div className="search">
        <MagnifyingGlass aria-hidden />
        <input
          ref={search}
          className="searchinput"
          type="search"
          role="combobox"
          aria-label={copy.label}
          aria-expanded={shown.length > 0}
          aria-controls="logins"
          aria-autocomplete="list"
          aria-activedescendant={current ? rowId(current.uuid) : undefined}
          placeholder={copy.placeholder(accounts.length)}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setHighlight(0)
            setRefusal('')
          }}
          onKeyDown={onKeyDown}
        />
        <IconButton label={PICKER_COPY.close} onClick={onClose}>
          <X aria-hidden />
        </IconButton>
      </div>
      {shown.length ? (
        <ul id="logins" className="rows" role="listbox" aria-label={copy.list}>
          {shown.map((a) => (
            <li
              key={a.uuid}
              id={rowId(a.uuid)}
              className="row"
              role="option"
              aria-selected={a === current}
              // Keep focus in the search box; the click fills.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setHighlight(shown.indexOf(a))}
              onClick={(e) => fill(a, e.nativeEvent.isTrusted)}
            >
              <span className="badge" aria-hidden>
                {kind === 'card' ? (
                  <CreditCard size={14} />
                ) : (
                  (a.title || a.username || '?').charAt(0).toUpperCase()
                )}
              </span>
              <span className="meta">
                <span className="title">{a.title}</span>
                <span className="user">
                  {a.username || (kind === 'card' ? '' : '(no username)')}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty" role="status">
          {copy.noMatch}
        </div>
      )}
      {refusal ? (
        <div className="notice" role="alert">
          {refusal}
        </div>
      ) : null}
      <div className="foot">{PICKER_COPY.foot}</div>
    </div>
  )
}
