// Recording from the mic: who owns which stream and recorder. Pure; the panel supplies the
// browser's getUserMedia and MediaRecorder (src/sidepanel/useRecorder.ts).

export interface TrackLike {
  stop(): void
}

export interface StreamLike {
  getTracks(): readonly TrackLike[]
}

export interface RecorderLike {
  readonly state: string
  readonly mimeType: string
  start(): void
  stop(): void
}

/** What a recorder reports: each chunk of audio, and that it stopped. */
export interface RecorderEvents {
  data(chunk: Blob): void
  stopped(): void
}

export interface RecordingDeps {
  /** The mic stream (getUserMedia). */
  request(): Promise<StreamLike>
  record(stream: StreamLike, events: RecorderEvents): RecorderLike
  /** Stops a recording that runs past the limit. */
  later(run: () => void, ms: number): void
  recording(): void
  /** A recording ended. `discarded`: cancelled, so nothing should be transcribed. */
  done(chunks: Blob[], type: string, discarded: boolean): void
  /** The mic could not be opened. */
  failed(error: unknown): void
}

export const MAX_RECORDING_MS = 120_000

export interface RecordingControl {
  /** Ask for the mic and record. Does nothing while a start is pending or a recording runs. */
  start(): void
  /** Stop and hand the recording on. Before the mic answers, gives the start up. */
  stop(): void
  /** Stop and discard. */
  cancel(): void
  /** The panel is closing: stop everything, including a stream still on its way. */
  dispose(): void
}

const release = (stream: StreamLike) => stream.getTracks().forEach((t) => t.stop())

/**
 * One start at a time. A second click while the mic is still being asked used to start a second
 * request; both streams then recorded, Stop reached only the newer one, and the older kept the
 * mic open and later sent its own transcript. Now each start has a number: a stream that arrives
 * for a start that was given up, replaced or disposed is released at once, and every stream this
 * owns is released on dispose.
 */
export function createRecordingControl(deps: RecordingDeps): RecordingControl {
  let recorder: RecorderLike | null = null
  let pending = false
  let current = 0
  let discard = false
  let disposed = false
  const owned = new Set<StreamLike>()

  const stop = () => {
    if (pending) {
      // The mic has not answered yet: whatever it sends for this start is let go.
      pending = false
      current++
    }
    const rec = recorder
    recorder = null
    rec?.stop()
  }

  return {
    start() {
      if (disposed || pending || recorder) {
        return
      }
      discard = false
      pending = true
      const attempt = ++current
      void deps
        .request()
        .then((stream) => {
          if (attempt !== current || disposed) {
            release(stream)
            return
          }
          pending = false
          owned.add(stream)
          const chunks: Blob[] = []
          const rec = deps.record(stream, {
            data: (chunk) => chunks.push(chunk),
            stopped: () => {
              release(stream)
              owned.delete(stream)
              deps.done(chunks, rec.mimeType, discard)
            }
          })
          recorder = rec
          rec.start()
          deps.recording()
          deps.later(() => (rec.state === 'recording' ? rec.stop() : undefined), MAX_RECORDING_MS)
        })
        .catch((e: unknown) => {
          if (attempt === current) {
            pending = false
            deps.failed(e)
          }
        })
    },
    stop,
    cancel() {
      discard = true
      stop()
    },
    dispose() {
      disposed = true
      discard = true
      stop()
      owned.forEach(release)
      owned.clear()
    }
  }
}
