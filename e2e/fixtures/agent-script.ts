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

export function agentReply(rawBody: string): unknown {
  const body = JSON.parse(rawBody) as { messages: Array<{ role: string; content?: string }> }
  const toolResults = body.messages.filter((m) => m.role === 'tool')
  switch (toolResults.length) {
    case 0:
      return toolCall('read_page', {})
    case 1: {
      // Find the search box id in the snapshot, the way a model would.
      const id = /\[(\d+)\] input:text "Search products"/.exec(toolResults[0]?.content ?? '')?.[1]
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
