// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// RFC 4180 CSV tokenizer and serializer. Format only; LastPass semantics live in csv.ts.
//
// Handles quoted fields containing commas, quotes ("" escape) and newlines, CRLF/LF/CR
// line endings, and a leading UTF-8 BOM. Values pass through verbatim: an import file is
// full of passwords, so nothing here trims, logs, or "fixes" a cell.

class Tokenizer {
  readonly rows: string[][] = []
  private row: string[] = []
  private cell = ''
  quoted = false

  constructor(private readonly src: string) {}

  private endCell(): void {
    this.row.push(this.cell)
    this.cell = ''
  }

  private endRow(): void {
    this.endCell()
    this.rows.push(this.row)
    this.row = []
  }

  /** Consume one character inside quotes. Returns how many characters were used. */
  private quotedStep(i: number): number {
    const ch = this.src[i]
    if (ch === '"' && this.src[i + 1] === '"') {
      this.cell += '"'
      return 2
    }
    if (ch === '"') {
      this.quoted = false
    } else {
      this.cell += ch
    }
    return 1
  }

  /** Consume one character outside quotes. Returns how many characters were used. */
  private plainStep(i: number): number {
    const ch = this.src[i] as string
    if (ch === '"' && this.cell === '') {
      this.quoted = true
    } else if (ch === ',') {
      this.endCell()
    } else if (ch === '\r' || ch === '\n') {
      this.endRow()
      return ch === '\r' && this.src[i + 1] === '\n' ? 2 : 1
    } else {
      this.cell += ch
    }
    return 1
  }

  run(): void {
    let i = 0
    while (i < this.src.length) {
      i += this.quoted ? this.quotedStep(i) : this.plainStep(i)
    }
    // A trailing newline ends the last row; it does not start an empty one.
    if (!this.quoted && (this.cell !== '' || this.row.length > 0)) {
      this.endRow()
    }
  }
}

/** Parse CSV text into rows of cells. Null when a quoted field is never closed. */
export function parseCsv(text: string): string[][] | null {
  const t = new Tokenizer(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  t.run()
  return t.quoted ? null : t.rows
}

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/

export function escapeCell(value: string): string {
  return NEEDS_QUOTES.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** Serialize rows, LF line endings, with a trailing newline. */
export function serializeCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(escapeCell).join(',')).join('\n') + (rows.length > 0 ? '\n' : '')
}
