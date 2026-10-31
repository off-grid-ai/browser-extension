// What a list that loads its rows shows: a loading state until its first answer lands, then
// either its rows or its empty note. One rule for every list in the panel and the picker, so
// none of them says "nothing here" before it has asked.

export type LoadView = 'loading' | 'empty' | 'ready'

export function listView(loaded: boolean, count: number): LoadView {
  if (!loaded) {
    return 'loading'
  }
  return count > 0 ? 'ready' : 'empty'
}

/** The busy flag a list's container carries: true only while it waits for rows. */
export function busyWhile(view: LoadView): true | undefined {
  return view === 'loading' ? true : undefined
}
