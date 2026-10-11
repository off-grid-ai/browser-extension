// The tool catalog the stub desktop advertises.
//
// Native tools mirror OGAD's NATIVE_TOOL_SPECS (desktop
// src/main/tools/nativeActionToolExtension-logic.ts) by name, description and JSON schema,
// macOS set, so a model prompted here sees what it will see once the real catalog arrives
// over sync. Re-copy when the desktop table changes. One connector tool stands in for the
// user's connectors; it is labelled "(demo)" because no Notion account is involved.

import type { DesktopTool } from '../../../src/shared/desktop/link'

const str = (description: string): Record<string, unknown> => ({ type: 'string', description })

export const DEMO_CONNECTOR = 'Notion (demo)'

export const NATIVE_TOOLS: readonly DesktopTool[] = [
  {
    name: 'get_current_location',
    description:
      "Get the user's current device location as latitude, longitude, accuracy, and timestamp. Read-only; use it before a nearby task when the user has not supplied another starting location. If it fails, do not start Web Use or Computer Use; ask for an address or neighborhood.",
    parameters: { type: 'object', properties: {} },
    source: 'native'
  },
  {
    name: 'calendar_create_event',
    description:
      "Create an event in the user's macOS Calendar. Times are ISO 8601 (e.g. 2026-08-13T15:00:00). A Chat request runs directly.",
    parameters: {
      type: 'object',
      properties: {
        title: str('Event title'),
        start: str('Start time, ISO 8601'),
        end: str('End time, ISO 8601. Defaults to one hour after start.'),
        notes: str('Optional notes for the event'),
        allDay: { type: 'boolean', description: 'Whether the event lasts all day' },
        calendar: str('Calendar name; defaults to the default calendar')
      },
      required: ['title', 'start']
    },
    source: 'native'
  },
  {
    name: 'calendar_list_events',
    description:
      "List the user's macOS Calendar events between two ISO 8601 times. Read-only; runs without approval.",
    parameters: {
      type: 'object',
      properties: { start: str('Range start, ISO 8601'), end: str('Range end, ISO 8601') },
      required: ['start', 'end']
    },
    source: 'native'
  },
  {
    name: 'reminders_create',
    description:
      "Create a reminder in the user's macOS Reminders. Optional due time is ISO 8601. A Chat request runs directly.",
    parameters: {
      type: 'object',
      properties: {
        title: str('Reminder title'),
        notes: str('Optional notes for the reminder'),
        due: str('Optional due time, ISO 8601')
      },
      required: ['title']
    },
    source: 'native'
  },
  {
    name: 'reminders_list',
    description: "List the user's incomplete macOS reminders. Read-only; runs without approval.",
    parameters: { type: 'object', properties: {} },
    source: 'native'
  },
  {
    name: 'contacts_search',
    description:
      "Search the user's macOS Contacts by name. Returns matching names with their phone numbers and emails. Read-only; runs without approval.",
    parameters: {
      type: 'object',
      properties: { query: str('Name to search for') },
      required: ['query']
    },
    source: 'native'
  },
  {
    name: 'messages_send',
    description:
      "Send an iMessage from the user's Mac. 'to' is a phone number or email handle - use contacts_search first if you only have a name. A Chat request runs directly.",
    parameters: {
      type: 'object',
      properties: { to: str('Phone number or email handle'), text: str('Message text') },
      required: ['to', 'text']
    },
    source: 'native'
  },
  {
    name: 'mail_send',
    description: "Send an email from the user's Mac Mail. A Chat request runs directly.",
    parameters: {
      type: 'object',
      properties: {
        to: str('Recipient email address'),
        subject: str('Email subject'),
        body: str('Email body')
      },
      required: ['to']
    },
    source: 'native'
  },
  {
    name: 'open_url',
    description:
      "Open a URL or app scheme in the user's default browser or app (a web page, a mailto: draft, whatsapp://send). It ONLY opens - no searching, clicking, playing, logging in, or submitting. If the goal needs anything DONE on a website, use web_use unless the user explicitly requires their existing default-browser session, cookies, history, cache, or signed-in account. For that case, open the page with open_url, then control the visible browser with computer_use.",
    parameters: {
      type: 'object',
      properties: { url: str('The URL or app-scheme link to open') },
      required: ['url']
    },
    source: 'native'
  },
  {
    name: 'web_use',
    description:
      "Do a task on a website in Off Grid AI's own built-in browser - playing or watching a video (YouTube, etc.), searching a site and opening a result, checking in for a flight, placing an order, filling a form, or logging in. Use this whenever the goal needs to click, type, or navigate a page, not merely open it, unless the user explicitly requires their existing default-browser session, cookies, history, cache, or signed-in account. That case requires open_url followed by computer_use. For a task near the user's current location, call get_current_location first and start Web Use only when it returns coordinates. Web Use runs INSIDE Off Grid AI's browser and never touches the user's cursor, keyboard, or their own browser, so the user keeps working while it goes; it hands control back for any sign-in, one-time code, or payment. Use the full conversation. Ask the user before calling this tool only when a material fact is missing. Call it once for the complete goal. Do not call it again while that task runs. Live progress and the final result appear in the chat.",
    parameters: {
      type: 'object',
      properties: {
        goal: str(
          'The complete task brief, including key inputs, constraints, and the point where Web Use must stop'
        ),
        url: str(
          'The site URL to start on (https://...), e.g. https://youtube.com. Always provide the site the task acts on.'
        )
      },
      required: ['goal']
    },
    source: 'native'
  },
  {
    name: 'computer_use',
    description:
      "Complete a task by controlling a visible desktop app directly, including the user's default browser when the task explicitly depends on its existing login, cookies, history, cache, recommendations, or signed-in account. The user watches in a supervised overlay and can stop or take over at any time; sign-ins and payments are handed back to them. Prefer web_use for website tasks that do not need the user's existing browser state, and prefer direct tools when they fit. Call computer_use once for the complete goal. Do not call it again while that task runs. Live progress and the final result appear in the chat.",
    parameters: {
      type: 'object',
      properties: {
        goal: str('The task to complete, in one sentence (e.g. "share the deck in WhatsApp")'),
        sessionLimitMinutes: {
          type: 'number',
          description:
            'Optional approved session limit in whole minutes. Use the value from the user brief.'
        }
      },
      required: ['goal']
    },
    source: 'native'
  }
]

export const CONNECTOR_TOOLS: readonly DesktopTool[] = [
  {
    name: 'notion_search',
    description:
      'Search pages in the connected Notion workspace by title and content. Read-only. Returns page titles with links.',
    parameters: {
      type: 'object',
      properties: { query: str('Words to search for') },
      required: ['query']
    },
    source: 'connector',
    connector: DEMO_CONNECTOR
  }
]

export const STUB_TOOLS: readonly DesktopTool[] = [...NATIVE_TOOLS, ...CONNECTOR_TOOLS]
