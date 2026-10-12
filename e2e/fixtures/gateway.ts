// Stub gateway for e2e. Speaks the real wire format (SSE frames, the [DONE] sentinel,
// the OpenAI /v1/models envelope) so the extension is exercised against the actual
// contract rather than a convenient fake.
//
// Scenarios exist so the failure paths are testable. A suite that only covers the happy
// path leaves the four messages a user is most likely to see completely unverified.

import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createManagementState, handleManagement, type ManagementState } from './management'
import { agentReply } from './agent-script'
import { createStubDesktopBridge, type StubDesktopBridge } from './desktop-bridge'

const PAGES = resolve(dirname(fileURLToPath(import.meta.url)), 'pages')

export type Scenario =
  | 'ok'
  | 'versions' // different answers expose which response is used as later context
  | 'no-model' // gateway up, nothing activated
  | 'truncated' // stream cut before [DONE]
  | 'malformed' // one unparseable frame mid-stream
  | 'slow' // holds the stream open, so cancellation is observable
  | 'vision' // advertises a vision-capable model, so the screenshot control appears
  | 'no-projector' // model is active but has no mmproj, the real no-vision failure
  | 'agent' // non-streaming tool-call completions that drive a scripted agent run
  | 'thinking' // a reasoning model: reasoning_content frames before the answer
  | 'chat-only' // only a text model, which answers a tool probe in prose: media and agent hide

export interface StubGateway {
  readonly port: number
  readonly url: string
  /**
   * Bodies of every /v1/chat/completions request received, in order.
   *
   * Lets a spec assert what was actually SENT, not just what was rendered. The
   * context-across-turns test needs exactly this: whether the second request carried the
   * first exchange is invisible from the UI.
   */
  chatBodies(): string[]
  /** Model, settings and media routes: state plus a request log. */
  readonly management: ManagementState
  /** How long the scripted agent, and an 'ok' chat reply, wait before answering, in ms. */
  readonly pace: { agentDelayMs: number; chatDelayMs: number }
  /** The desktop's extension bridge: real pairing and sealed calls over demo data. */
  readonly desktop: StubDesktopBridge
  close(): Promise<void>
}

const frame = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

export async function startStubGateway(
  scenario: Scenario = 'ok',
  port = 7878
): Promise<StubGateway> {
  const pace = { agentDelayMs: 0, chatDelayMs: 0 }
  const chatBodies: string[] = []
  let answerVersion = 0
  const management = createManagementState()
  const desktop = await createStubDesktopBridge(
    undefined,
    `http://127.0.0.1:${port}/v1`,
    management
  )
  if (scenario === 'no-model') management.active.text = null
  if (scenario === 'vision') {
    // The runtime's model is not in the catalog: the picker falls back to its id.
    management.active.text = 'stub-vision'
  }

  const server: Server = createServer((req, res) => {
    if (desktop.handle(req, res)) {
      return
    }
    if (scenario !== 'no-model' && handleManagement(req, res, management)) {
      return
    }
    // Synthetic pages, served on loopback so the agent and autofill have a real tab to work in.
    // `?slow=ms` answers late, the way a real site does, for tests about load timing.
    const pageMatch = /^\/pages\/([\w-]+\.html)(?:\?slow=(\d{1,4}))?$/.exec(req.url ?? '')
    const page = pageMatch?.[1]
    if (page) {
      setTimeout(
        () => {
          res.writeHead(200, { 'content-type': 'text/html' })
          res.end(readFileSync(resolve(PAGES, page)))
        },
        Number(pageMatch?.[2] ?? 0)
      )
      return
    }
    if (scenario === 'chat-only' && req.url?.endsWith('/v1/chat/completions')) {
      // Answer the tool probe the way a model without a tool template does: in prose.
      let raw = ''
      req.on('data', (c) => (raw += String(c)))
      req.on('end', () => {
        if (raw.includes('"tool_choice":"required"')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Pong.' } }] })
          )
          return
        }
        chatBodies.push(raw)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(`${frame('Hello from the stub')}data: [DONE]\n\n`)
      })
      return
    }
    if (scenario === 'agent' && req.url?.endsWith('/v1/chat/completions')) {
      let raw = ''
      req.on('data', (c) => (raw += String(c)))
      req.on('end', () => {
        chatBodies.push(raw)
        // Paced on request, so a spec can act (switch tabs) while a step is in flight.
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(agentReply(raw)))
        }, pace.agentDelayMs)
      })
      return
    }
    if (req.url?.endsWith('/v1/models')) {
      if (scenario === 'no-model') {
        res.writeHead(409, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'no active model' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      // `kind` is a non-standard field the real gateway sets from llm.hasVision(). The
      // extension gates the screenshot control on it, so the stub must speak it too —
      // otherwise the vision path is untested against the actual contract.
      // Shaped like desktop handleModelsList: the LLM, then the active image, speech (with
      // voices) and transcription picks, each listed only when installed. `chat-only` is a
      // desktop with just a text model.
      const llm = {
        // Follows the desktop's active pick, so switching in the picker is observable.
        id: scenario === 'vision' ? 'stub-vision' : (management.active.text ?? 'stub-model'),
        owned_by: 'local',
        kind: scenario === 'vision' ? 'vision' : 'chat'
      }
      const media =
        scenario === 'chat-only'
          ? []
          : [
              { id: 'stub-image', object: 'model', kind: 'image' },
              { id: 'kokoro', object: 'model', kind: 'speech', voices: ['af_heart', 'bm_george'] },
              { id: 'ggml-base.bin', object: 'model', kind: 'transcription' }
            ]
      res.end(JSON.stringify({ data: [llm, ...media] }))
      return
    }

    if (req.url?.endsWith('/v1/chat/completions')) {
      if (scenario === 'no-projector') {
        // The exact error the desktop throws from llm.ts assertImageInputSupported.
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            error: 'Active chat model does not support image input (no vision projector)'
          })
        )
        return
      }

      let raw = ''
      req.on('data', (chunk) => {
        raw += String(chunk)
      })
      req.on('end', () => {
        chatBodies.push(raw)
      })

      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })

      if (scenario === 'versions') {
        answerVersion += 1
        res.write(frame(`Answer version ${answerVersion}.`))
        res.end('data: [DONE]\n\n')
        return
      }

      if (scenario === 'slow') {
        // First token, then hold the connection open indefinitely. Without this there is no
        // window in which the Stop button exists, so a cancel test would race the stream.
        //
        // Deliberately NO `req.on('close', ...)` teardown here. Recording the request body
        // above attaches a 'data' listener, which makes the request stream flow and complete
        // — so a req 'close' handler fires the instant the body ends, destroying the response
        // immediately and turning this scenario into the `truncated` one. The server socket
        // is cleaned up by close() in the spec's afterEach.
        res.write(frame('Working'))
        return
      }

      if (scenario === 'thinking') {
        // llama.cpp with reasoning_format: reasoning streams in its own field first.
        for (const part of ['The user wants ', 'a greeting. ', 'Keep it short.']) {
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: part } }] })}\n\n`
          )
        }
      }
      res.write(frame('Hello'))
      if (scenario === 'malformed') {
        res.write('data: {broken\n\n')
      }
      // Flush in the write callback before destroying. Calling res.destroy() straight
      // after write() discards the buffered bytes, so the client would see an empty
      // stream instead of the partial reply this scenario exists to produce.
      if (scenario === 'truncated') {
        res.write(frame(' from the stub'), () => {
          setTimeout(() => res.destroy(), 50)
        })
        return
      }
      const finish = () => {
        res.write(frame(' from the stub'))
        // llama.cpp's timings on the last frame: what Generation details shows.
        res.write(
          `data: ${JSON.stringify({ choices: [], timings: { prompt_n: 12, predicted_n: 5, predicted_per_second: 42.5 } })}\n\n`
        )
        res.write('data: [DONE]\n\n')
        res.end()
      }
      // A reply that takes a while, so a test can act while it runs (the message queue).
      if (pace.chatDelayMs > 0) {
        setTimeout(finish, pace.chatDelayMs)
      } else {
        finish()
      }
      return
    }

    res.writeHead(404).end('Not Found')
  })

  // Port 7878 is not configurable here: the manifest pins host_permissions to it, so the
  // stub has to be the thing answering. That makes a bound port a hard conflict, and without
  // this handler it surfaced as EVERY spec failing with a raw EADDRINUSE — which reads as a
  // broken suite rather than "something else owns the port".
  //
  // The most likely something else is the real Off Grid AI Desktop app: if it is running,
  // its gateway holds 7878 and the e2e cannot run. The desktop repo hits the same problem and
  // handles it the same way (see its pre-push hook's port_busy check).
  await new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        reject(
          new Error(
            `Port ${port} is already in use, so the stub gateway cannot start. ` +
              'Quit Off Grid AI Desktop (its gateway binds this port) or kill a stale test ' +
              `server with: lsof -ti tcp:${port} | xargs kill -9`
          )
        )
        return
      }
      reject(error)
    })
    server.listen(port, '127.0.0.1', () => resolve())
  })

  server.on('upgrade', (req, socket, head) => {
    if (!desktop.upgrade(req, socket, head)) {
      socket.destroy()
    }
  })

  return {
    port,
    url: `http://127.0.0.1:${port}/v1`,
    // Tool-support probes are excluded: specs assert on the conversation requests.
    chatBodies: () => chatBodies.filter((b) => !b.includes('"tool_choice":"required"')),
    management,
    pace,
    desktop,
    close: () =>
      new Promise<void>((resolve) => {
        // closeAllConnections() before close(): the `slow` scenario deliberately leaves a
        // response open, and server.close() only stops accepting NEW connections — it waits
        // for existing ones. Without this the port stays bound past the test and the next
        // spec fails with EADDRINUSE, which reads as a flake rather than a leak.
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}
