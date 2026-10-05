// Agent tools: what the model may do to the user's tab, and the validator that turns a
// model's tool call into a typed action.
//
// The model's arguments are untrusted output (a page can steer a model), so every call is
// validated like any other inbound message: unknown tools, wrong types, non-http(s) URLs and
// out-of-range ids are refused with a reason the model can read and correct.

export type AgentAction =
  | { readonly tool: 'read_page' }
  | { readonly tool: 'click'; readonly id: number }
  | { readonly tool: 'type'; readonly id: number; readonly text: string; readonly submit: boolean }
  | { readonly tool: 'select'; readonly id: number; readonly value: string }
  | { readonly tool: 'scroll'; readonly direction: 'up' | 'down' }
  | { readonly tool: 'navigate'; readonly url: string }
  | { readonly tool: 'go_back' }
  | { readonly tool: 'search_chats'; readonly query: string }
  /** A tool that runs on Off Grid AI Desktop (its native tools and connectors). */
  | { readonly tool: 'desktop'; readonly name: string; readonly args: Record<string, unknown> }

export type ToolName = AgentAction['tool']

interface ToolSpec {
  readonly name: ToolName
  readonly description: string
  readonly parameters: Record<string, unknown>
}

const ID = { type: 'integer', description: 'Element id from the last read_page result.' }

/** OpenAI-format tool definitions sent with every agent request. */
export const AGENT_TOOLS: readonly ToolSpec[] = [
  {
    name: 'read_page',
    description:
      'Read the current tab: its URL, title, visible text, and the interactive elements with numeric ids. Call this first, and again after anything that changes the page.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'click',
    description: 'Click a link, button, checkbox or other element by id.',
    parameters: { type: 'object', properties: { id: ID }, required: ['id'] }
  },
  {
    name: 'type',
    description:
      'Replace the text in an input or textarea by id. Set submit to true to press Enter afterwards (e.g. a search box). Password fields are refused.',
    parameters: {
      type: 'object',
      properties: { id: ID, text: { type: 'string' }, submit: { type: 'boolean' } },
      required: ['id', 'text']
    }
  },
  {
    name: 'select',
    description: 'Choose an option in a <select> by its visible text or value.',
    parameters: {
      type: 'object',
      properties: { id: ID, value: { type: 'string' } },
      required: ['id', 'value']
    }
  },
  {
    name: 'scroll',
    description: 'Scroll the page one screen up or down.',
    parameters: {
      type: 'object',
      properties: { direction: { type: 'string', enum: ['up', 'down'] } },
      required: ['direction']
    }
  },
  {
    name: 'navigate',
    description: 'Open an http(s) URL in the current tab.',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  {
    name: 'go_back',
    description: 'Go back one page in the tab history.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'search_chats',
    description:
      "Search the user's previous Off Grid AI chats in this browser by keywords. Use when the user refers to something discussed before.",
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }
  }
]

export function toolsForRequest(): unknown[] {
  return AGENT_TOOLS.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }))
}

export type ParsedCall = { ok: true; action: AgentAction } | { ok: false; reason: string }

const MAX_TEXT = 5000
const MAX_ID = 10_000

function asId(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_ID ? n : null
}

function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') {
    return null
  }
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

type Args = Record<string, unknown>
type Parser = (a: Args) => AgentAction | string

const PARSERS: Record<ToolName, Parser> = {
  // Never valid as a direct call: desktop tools are matched by name in the agent loop
  // (parseDesktopCall), and the content script must never be able to ask for one.
  desktop: () => 'Desktop tools are called by their own names.',
  read_page: () => ({ tool: 'read_page' }),
  go_back: () => ({ tool: 'go_back' }),
  click: (a) => {
    const id = asId(a.id)
    return id === null ? 'click needs a numeric id from read_page.' : { tool: 'click', id }
  },
  type: (a) => {
    const id = asId(a.id)
    if (id === null || typeof a.text !== 'string') {
      return 'type needs a numeric id and a text string.'
    }
    return { tool: 'type', id, text: a.text.slice(0, MAX_TEXT), submit: a.submit === true }
  },
  select: (a) => {
    const id = asId(a.id)
    if (id === null || typeof a.value !== 'string') {
      return 'select needs a numeric id and a value string.'
    }
    return { tool: 'select', id, value: a.value }
  },
  scroll: (a) =>
    a.direction === 'up' || a.direction === 'down'
      ? { tool: 'scroll', direction: a.direction }
      : 'scroll direction must be "up" or "down".',
  navigate: (a) => {
    const url = safeUrl(a.url)
    return url ? { tool: 'navigate', url } : 'navigate needs an http(s) URL.'
  },
  search_chats: (a) =>
    typeof a.query === 'string' && a.query.trim()
      ? { tool: 'search_chats', query: a.query.slice(0, 200) }
      : 'search_chats needs a query.'
}

/** Validate one tool call. `rawArgs` is the JSON string (or object) the model produced. */
export function parseToolCall(name: unknown, rawArgs: unknown): ParsedCall {
  if (typeof name !== 'string' || !Object.hasOwn(PARSERS, name)) {
    return { ok: false, reason: `Unknown tool ${String(name)}.` }
  }
  let args: unknown = rawArgs ?? {}
  if (typeof args === 'string') {
    try {
      args = args.trim() ? JSON.parse(args) : {}
    } catch {
      return { ok: false, reason: `Arguments for ${name} were not valid JSON.` }
    }
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return { ok: false, reason: `Arguments for ${name} must be an object.` }
  }
  const result = (PARSERS[name as ToolName] as Parser)(args as Args)
  return typeof result === 'string' ? { ok: false, reason: result } : { ok: true, action: result }
}

/** A call to one of the desktop's tools, when `name` is in the catalog the run was given. */
export function parseDesktopCall(
  name: string,
  rawArgs: unknown,
  catalog: ReadonlySet<string>
): ParsedCall | null {
  if (!catalog.has(name)) {
    return null
  }
  let args: unknown = rawArgs ?? {}
  if (typeof args === 'string') {
    try {
      args = args.trim() ? JSON.parse(args) : {}
    } catch {
      return { ok: false, reason: `Arguments for ${name} were not valid JSON.` }
    }
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return { ok: false, reason: `Arguments for ${name} must be an object.` }
  }
  return { ok: true, action: { tool: 'desktop', name, args: args as Record<string, unknown> } }
}

/** A short, human label for the step list in the panel. */
export function stepLabel(action: AgentAction, elementLabel?: string): string {
  const target = elementLabel ? ` "${elementLabel.slice(0, 40)}"` : ''
  switch (action.tool) {
    case 'read_page':
      return 'Reading the page'
    case 'click':
      return `Clicking${target || ` element ${action.id}`}`
    case 'type':
      return `Typing into${target || ` element ${action.id}`}`
    case 'select':
      return `Choosing "${action.value.slice(0, 40)}"`
    case 'scroll':
      return `Scrolling ${action.direction}`
    case 'navigate':
      return `Opening ${new URL(action.url).host}`
    case 'go_back':
      return 'Going back'
    case 'search_chats':
      return `Searching previous chats for "${action.query.slice(0, 40)}"`
    case 'desktop':
      return `Off Grid AI Desktop: ${action.name.replace(/_/g, ' ')}`
    default:
      return 'Working'
  }
}

/** Page actions that can open another page (a link, a submit, a select's onchange). */
const NAVIGATING: ReadonlySet<ToolName> = new Set(['click', 'type', 'select'])

/** After one of these, the run waits for any page it opened before the next step. */
export const actionMayNavigate = (action: AgentAction): boolean => NAVIGATING.has(action.tool)

/** Actions that act on the page, and so need ids from a snapshot taken after the last one. */
const PAGE_ACTIONS: ReadonlySet<ToolName> = new Set([
  'click',
  'type',
  'select',
  'scroll',
  'navigate',
  'go_back'
])

export const isPageAction = (action: AgentAction): boolean => PAGE_ACTIONS.has(action.tool)

/**
 * The extension's own page (the panel opened as a tab or window): never a run's tab. Any other
 * tab is, a new tab included; one it cannot read, it navigates.
 */
export const isOwnPage = (url: string | undefined, extensionBase: string): boolean =>
  Boolean(url && extensionBase && url.startsWith(extensionBase))
