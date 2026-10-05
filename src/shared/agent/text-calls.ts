// Tool calls a model wrote as TEXT instead of on the native tool_calls channel.
//
// Small local models (Qwen, Gemma) often write a call as `<tool_call>{...}</tool_call>`, a
// fenced json block, a bare {"name", "arguments"} object, or Qwen's `<|tool_call_start|>`
// wrapper. Without this the turn has no call and the model only narrates what it would do.
// Ported from the desktop (src/main/tools/tool-call-parse.ts), same license. Pure.

export interface TextCall {
  readonly name: string
  readonly args: Record<string, unknown>
}

const THINK = /<think>[\s\S]*?(?:<\/think>|$)/gi
const QWEN_BLOCK = /<\|tool_call_start\|>([\s\S]*?)(?:<\|tool_call_end\|>|$)/gi
const TAG = /<\|?tool_call\|?>|<invoke\b[^>]*>/i
const CONTROL = /<\|[a-z_]+\|>|<\/?tool_call>/gi

/** Removes inline thinking, a leftover </think> included, so neither parses nor shows. */
export function stripThinking(text: string): string {
  const closed = text.lastIndexOf('</think>')
  const tail = closed === -1 ? text : text.slice(closed + '</think>'.length)
  return tail.replace(THINK, '')
}

/** What the user may see: no thinking, no tool-call markup, no chat control tokens. */
export function visibleAnswer(text: string): string {
  return stripThinking(text).replace(QWEN_BLOCK, '').replace(CONTROL, '').trim()
}

/** Lenient JSON: curly quotes, trailing commas and, last, unquoted keys. */
function parseLenient(raw: string): unknown {
  const cleaned = raw
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .trim()
  for (const attempt of [cleaned, cleaned.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":')]) {
    try {
      return JSON.parse(attempt) as unknown
    } catch {
      // Next attempt.
    }
  }
  return null
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Name under name/tool (or an OpenAI-shaped function), args under arguments/parameters/args. */
function asCall(obj: unknown): TextCall | null {
  if (!isObject(obj)) {
    return null
  }
  if (isObject(obj.function)) {
    return asCall(obj.function)
  }
  const name = [obj.name, obj.tool].find((v): v is string => typeof v === 'string' && v !== '')
  if (!name) {
    return null
  }
  const raw = obj.arguments ?? obj.parameters ?? obj.args ?? {}
  const args = typeof raw === 'string' ? parseLenient(raw) : raw
  return { name, args: isObject(args) ? args : {} }
}

/** Inside a JSON string: braces do not count, and an escaped quote does not end it. */
function inStringStep(state: { inString: boolean; escaped: boolean }, ch: string | undefined) {
  if (state.escaped) {
    state.escaped = false
  } else if (ch === '\\') {
    state.escaped = true
  } else if (ch === '"') {
    state.inString = false
  }
}

/** The top-level {...} objects in text, brace-balanced; an object cut off at the end is closed. */
export function balancedObjects(text: string): string[] {
  const out: string[] = []
  const state = { depth: 0, start: -1, inString: false, escaped: false }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (state.inString) {
      inStringStep(state, ch)
      continue
    }
    if (ch === '"') {
      state.inString = true
    } else if (ch === '{') {
      state.start = state.depth === 0 ? i : state.start
      state.depth++
    } else if (ch === '}' && state.depth > 0) {
      state.depth--
      if (state.depth === 0) {
        out.push(text.slice(state.start, i + 1))
      }
    }
  }
  if (state.depth > 0) {
    out.push(text.slice(state.start) + '}'.repeat(state.depth))
  }
  return out
}

const callsIn = (text: string): TextCall[] =>
  balancedObjects(text)
    .map((o) => asCall(parseLenient(o)))
    .filter((c): c is TextCall => c !== null)

/** `name{...}`, `name({...})` or `call:name(...)` inside Qwen's wrapper. */
function namedCall(body: string): TextCall | null {
  const named = /^(?:call:)?([A-Za-z_]\w*)\s*(?:\(\s*(\{[\s\S]*\})\s*\)|(\{[\s\S]*\}))?$/.exec(body)
  if (!named?.[1]) {
    return null
  }
  const args = parseLenient(named[2] ?? named[3] ?? '{}')
  return isObject(args) ? { name: named[1], args } : null
}

function qwenCalls(text: string): TextCall[] {
  const calls: TextCall[] = []
  for (const match of text.matchAll(QWEN_BLOCK)) {
    const body = (match[1] ?? '').trim()
    const json = callsIn(body)
    const named = json.length ? null : namedCall(body)
    calls.push(...json, ...(named ? [named] : []))
  }
  return calls
}

function fencedCalls(text: string): TextCall[] {
  return [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].flatMap((m) => callsIn(m[1] ?? ''))
}

/** A bare object counts only with an args key too, so a JSON answer is not taken for a call. */
function bareCalls(text: string): TextCall[] {
  return balancedObjects(text)
    .filter((o) => /"?(name|tool)"?\s*:/.test(o) && /"?(arguments|parameters|args)"?\s*:/.test(o))
    .map((o) => asCall(parseLenient(o)))
    .filter((c): c is TextCall => c !== null)
}

/** Tool calls recovered from model text, or [] for plain prose. */
export function parseTextCalls(raw: string): TextCall[] {
  const text = stripThinking(raw)
  const qwen = qwenCalls(text)
  if (qwen.length || !text.includes('{')) {
    return qwen
  }
  const tagAt = text.search(TAG)
  const tagged = tagAt === -1 ? [] : callsIn(text.slice(tagAt))
  if (tagged.length) {
    return tagged
  }
  const fenced = fencedCalls(text)
  return fenced.length ? fenced : bareCalls(text)
}
