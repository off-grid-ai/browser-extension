import { describe, expect, it } from 'vitest'
import { balancedObjects, parseTextCalls, stripThinking, visibleAnswer } from './text-calls'

describe('parseTextCalls: tool calls small models write as text', () => {
  it.each([
    ['a <tool_call> tag', '<tool_call>{"name":"click","arguments":{"id":3}}</tool_call>'],
    ['a <|tool_call|> tag', 'Ok <|tool_call|>{"name":"click","arguments":{"id":3}}'],
    ['an <invoke> tag', '<invoke name="x">{"name":"click","parameters":{"id":3}}</invoke>'],
    ['a json fence', 'Sure.\n```json\n{"tool":"click","args":{"id":3}}\n```'],
    ['a bare object', '{"name":"click","arguments":{"id":3}}'],
    ['an OpenAI-shaped object', '{"function":{"name":"click","arguments":"{\\"id\\":3}"}}'],
    ['Qwen json', '<|tool_call_start|>{"name":"click","arguments":{"id":3}}<|tool_call_end|>'],
    ['Qwen name{...}', '<|tool_call_start|>click{"id":3}<|tool_call_end|>'],
    ['Qwen call:name(...)', '<|tool_call_start|>call:click({"id":3})<|tool_call_end|>'],
    ['curly quotes and a trailing comma', '<tool_call>{“name”:"click","arguments":{"id":3,}}'],
    ['unquoted keys', '<tool_call>{name:"click",arguments:{id:3}}</tool_call>'],
    ['a call cut off at the token cap', '<tool_call>{"name":"click","arguments":{"id":3'],
    [
      'a call after inline thinking',
      '<think>maybe {"name":"no"}</think>{"name":"click","args":{"id":3}}'
    ]
  ])('reads %s', (_label, text) => {
    expect(parseTextCalls(text)).toEqual([{ name: 'click', args: { id: 3 } }])
  })

  it('reads several calls', () => {
    const text =
      '<tool_call>{"name":"a","arguments":{}}</tool_call><tool_call>{"name":"b","arguments":{}}'
    expect(parseTextCalls(text).map((c) => c.name)).toEqual(['a', 'b'])
  })

  it.each([
    ['prose', 'The price is 42 dollars.'],
    ['a JSON answer', '{"answer": 42}'],
    ['a bare name with no args key', '{"name": "Ada Lovelace"}'],
    ['broken JSON', '{"tool": click'],
    ['a call only inside thinking', '<think>{"name":"click","arguments":{}}</think>Done.'],
    ['a Qwen block with no name', '<|tool_call_start|>???<|tool_call_end|>']
  ])('leaves %s alone', (_label, text) => {
    expect(parseTextCalls(text)).toEqual([])
  })

  it('keeps braces inside strings from splitting an object', () => {
    expect(balancedObjects('x {"a":"}{\\"","b":{"c":1}} y')).toEqual(['{"a":"}{\\"","b":{"c":1}}'])
  })

  it('treats non-object args as none', () => {
    expect(parseTextCalls('<tool_call>{"name":"read_page","arguments":"oops"}')).toEqual([
      { name: 'read_page', args: {} }
    ])
  })
})

describe('visibleAnswer', () => {
  it('drops thinking, call markup and control tokens', () => {
    expect(
      visibleAnswer('<think>hmm</think> The cart has 2 items.<|im_end|><|tool_call_start|>x{}')
    ).toBe('The cart has 2 items.')
    expect(stripThinking('reasoning that never opened</think>Answer')).toBe('Answer')
    expect(stripThinking('<think>still thinking')).toBe('')
  })
})
