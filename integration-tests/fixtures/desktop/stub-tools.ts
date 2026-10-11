// Running a tool on the stub desktop: argument validation plus synthetic results.
//
// Every output starts with "[Demo desktop]" so neither the model nor the user mistakes it
// for a real action. Read tools return fake data (demo contacts, demo events); tools that
// would change something or reach someone answer "Would ..." and never claim it happened.

import type { DesktopTool, ToolRun } from '../../../src/shared/desktop/link'
import { STUB_TOOLS } from './stub-tools-catalog'

export const DEMO_PREFIX = '[Demo desktop]'

type Args = Record<string, unknown>
type Runner = (args: Args, now: number) => ToolRun

const ok = (text: string): ToolRun => ({ ok: true, output: `${DEMO_PREFIX} ${text}` })
const fail = (text: string): ToolRun => ({ ok: false, output: `${DEMO_PREFIX} ${text}` })
const json = (value: unknown): ToolRun => ok(JSON.stringify(value))
const s = (v: unknown): string => (typeof v === 'string' ? v : '')

const HOUR = 3_600_000

const TYPE_CHECKS: Readonly<Record<string, (v: unknown) => boolean>> = {
  string: (v) => typeof v === 'string',
  boolean: (v) => typeof v === 'boolean',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v)
}

function schemaOf(tool: DesktopTool): {
  properties: Record<string, { type?: unknown }>
  required: string[]
} {
  const p = tool.parameters as {
    properties?: Record<string, { type?: unknown }>
    required?: string[]
  }
  return { properties: p.properties ?? {}, required: p.required ?? [] }
}

/** Null when `args` satisfies the tool's schema, else a reason the model can act on. */
export function validateToolArgs(tool: DesktopTool, args: unknown): string | null {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return 'Arguments must be a JSON object.'
  }
  const a = args as Args
  const { properties, required } = schemaOf(tool)
  const missing = required.filter((k) => a[k] === undefined || a[k] === null || a[k] === '')
  if (missing.length > 0) {
    return `Missing required argument: ${missing.join(', ')}.`
  }
  for (const [key, spec] of Object.entries(properties)) {
    const check = typeof spec.type === 'string' ? TYPE_CHECKS[spec.type] : undefined
    if (a[key] !== undefined && check !== undefined && !check(a[key])) {
      return `Argument ${key} must be a ${String(spec.type)}.`
    }
  }
  return null
}

function isoTime(v: unknown): number | null {
  const t = Date.parse(s(v))
  return Number.isNaN(t) ? null : t
}

const DEMO_CONTACTS = [
  { name: 'Sam Demo', phones: ['+1 555 0100'], emails: ['sam@offgrid.test'] },
  { name: 'Alex Example', phones: ['+1 555 0101'], emails: ['alex@example.test'] },
  { name: 'Jordan Sample', phones: ['+1 555 0102'], emails: ['jordan@example.test'] }
]

function listEvents(args: Args): ToolRun {
  const start = isoTime(args.start)
  const end = isoTime(args.end)
  if (start === null || end === null || end < start) {
    return fail('start and end must be ISO 8601 times, with end after start.')
  }
  const events = [
    { title: 'Standup (demo)', offset: HOUR, length: HOUR / 2 },
    { title: 'Lunch with Sam Demo (demo)', offset: 4 * HOUR, length: HOUR }
  ]
    .filter((e) => start + e.offset < end)
    .map((e) => ({
      title: e.title,
      start: new Date(start + e.offset).toISOString(),
      end: new Date(start + e.offset + e.length).toISOString()
    }))
  return json(events)
}

function createEvent(args: Args): ToolRun {
  if (isoTime(args.start) === null || (args.end !== undefined && isoTime(args.end) === null)) {
    return fail('start and end must be ISO 8601 times.')
  }
  return ok(
    `Would create the calendar event "${s(args.title)}" at ${s(args.start)} (id demo-event-1). Nothing was added to a real calendar.`
  )
}

function openUrl(args: Args): ToolRun {
  try {
    const u = new URL(s(args.url))
    return ok(`Would open ${u.href}. Nothing was opened.`)
  } catch {
    return fail('url must be an absolute URL or app-scheme link.')
  }
}

const RUNNERS: Readonly<Record<string, Runner>> = {
  get_current_location: (_a, now) =>
    json({
      latitude: 0,
      longitude: 0,
      accuracy: 1000,
      timestamp: new Date(now).toISOString(),
      note: 'Demo location, not a real position.'
    }),
  calendar_create_event: createEvent,
  calendar_list_events: listEvents,
  reminders_create: (a) =>
    ok(`Would create the reminder "${s(a.title)}" (id demo-reminder-1). Nothing was saved.`),
  reminders_list: () =>
    json([
      { title: 'Water the plants (demo)' },
      { title: 'Return library book (demo)', notes: 'Synthetic reminder' }
    ]),
  contacts_search: (a) => {
    const q = s(a.query).toLowerCase()
    return json(DEMO_CONTACTS.filter((c) => c.name.toLowerCase().includes(q)))
  },
  messages_send: (a) => ok(`Would send an iMessage to ${s(a.to)}. Nothing was sent.`),
  mail_send: (a) => ok(`Would send an email to ${s(a.to)}. Nothing was sent.`),
  open_url: openUrl,
  web_use: (a) => ok(`Would run Web Use for: ${s(a.goal)}. No website was visited.`),
  computer_use: (a) => ok(`Would run Computer Use for: ${s(a.goal)}. No app was controlled.`),
  notion_search: (a) =>
    json([
      { title: `Notes on ${s(a.query)} (demo)`, url: 'https://notion.example.test/demo-1' },
      { title: 'Team handbook (demo)', url: 'https://notion.example.test/demo-2' }
    ])
}

/** Run one stub tool. Unknown names and invalid arguments come back ok:false with a reason. */
export function runStubTool(
  tools: readonly DesktopTool[],
  call: { readonly name: string; readonly args: unknown },
  now: number
): ToolRun {
  const tool = tools.find((t) => t.name === call.name)
  const runner = Object.prototype.hasOwnProperty.call(RUNNERS, call.name)
    ? RUNNERS[call.name]
    : undefined
  if (tool === undefined || runner === undefined) {
    return fail(`Unknown tool: ${call.name}.`)
  }
  const problem = validateToolArgs(tool, call.args)
  return problem === null ? runner(call.args as Args, now) : fail(problem)
}

export { STUB_TOOLS }
