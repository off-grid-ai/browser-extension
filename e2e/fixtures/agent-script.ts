// A scripted "model" for agent e2e: answers each non-streaming completion by how many tool
// results the conversation already has. Same OpenAI tool_calls shape llama-server returns.

const toolCall = (name: string, args: unknown) => ({
  choices: [
    {
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: `call-${name}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) }
          }
        ]
      }
    }
  ]
})

/** A task about the calendar exercises a DESKTOP tool instead of the page. */
function calendarReply(toolResults: Array<{ content?: string }>, offered: string[]): unknown {
  if (!offered.includes('calendar_list_events')) {
    return {
      choices: [{ message: { role: 'assistant', content: 'No calendar tool is available.' } }]
    }
  }
  if (toolResults.length === 0) {
    return toolCall('calendar_list_events', {
      start: '2026-10-04T00:00:00Z',
      end: '2026-10-05T00:00:00Z'
    })
  }
  const events = toolResults[0]?.content ?? ''
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content: `From your desktop calendar: ${events.includes('[Demo desktop]') ? 'demo events found' : 'nothing'}.`
        }
      }
    ]
  }
}

export function agentReply(rawBody: string): unknown {
  const body = JSON.parse(rawBody) as {
    messages: Array<{ role: string; content?: string }>
    tools?: Array<{ function: { name: string } }>
  }
  const toolResults = body.messages.filter((m) => m.role === 'tool')
  const task = body.messages.filter((m) => m.role === 'user').at(-1)?.content ?? ''
  const offered = (body.tools ?? []).map((t) => t.function.name)
  // A paired desktop does the web work: as its chat does, the model hands it the whole goal.
  if (offered.includes('web_use') && !offered.includes('read_page') && !/calendar/i.test(task)) {
    if (toolResults.length === 0) {
      return toolCall('web_use', { goal: 'Search this store for boots' })
    }
    const result = toolResults[0]?.content ?? ''
    return {
      choices: [
        { message: { role: 'assistant', content: result.replace(/^.*?finished: /s, '').trim() } }
      ]
    }
  }
  if (/calendar/i.test(task)) {
    return calendarReply(
      toolResults,
      (body.tools ?? []).map((t) => t.function.name)
    )
  }
  // Started from a blank tab: the run is told its tab cannot be read, so it opens the shop in
  // that tab first, then searches as from the page.
  const fromBlank = task.includes("The user's tab cannot be read")
  if (fromBlank && toolResults.length === 0) {
    return toolCall('navigate', { url: 'http://127.0.0.1:7878/pages/shop.html' })
  }
  const results = fromBlank ? toolResults.slice(1) : toolResults
  switch (results.length) {
    case 0:
      return toolCall('read_page', {})
    case 1: {
      // Find the search box id in the snapshot, the way a model would.
      const id = /\[(\d+)\] input:text "Search products"/.exec(results[0]?.content ?? '')?.[1]
      return toolCall('type', { id: Number(id ?? 0), text: 'boots', submit: true })
    }
    case 2:
      return toolCall('read_page', {})
    default:
      return {
        choices: [
          {
            message: {
              role: 'assistant',
              content: 'Searched for boots: 3 results, starting with Trail boots.'
            }
          }
        ]
      }
  }
}
