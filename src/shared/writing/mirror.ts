// What a plain field's mirror holds: its text cut at each flagged span, so each span becomes one
// measurable element. Pure.

export interface MirrorPiece {
  readonly text: string
  /** True for a flagged span (its own element); false for the text between. */
  readonly mark: boolean
}

/**
 * The pieces in order, spans in the order given. A trailing space keeps a final newline's empty
 * line measured, as a textarea draws it.
 */
export function mirrorPieces(
  value: string,
  spans: ReadonlyArray<readonly [number, number]>
): MirrorPiece[] {
  const out: MirrorPiece[] = []
  let at = 0
  for (const [start, end] of spans) {
    out.push({ text: value.slice(at, start), mark: false })
    out.push({ text: value.slice(start, end), mark: true })
    at = end
  }
  out.push({ text: `${value.slice(at)} `, mark: false })
  return out
}
