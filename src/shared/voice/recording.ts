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
  start(): void
  /** Stop and hand the recording on. */
  stop(): void
  /** Stop and discard. */
  cancel(): void
}

export function createRecordingControl(deps: RecordingDeps): RecordingControl {
  let recorder: RecorderLike | null = null
  let discard = false

  const stop = () => {
    recorder?.stop()
    recorder = null
  }

  return {
    start() {
      discard = false
      void deps
        .request()
        .then((stream) => {
          const chunks: Blob[] = []
          const rec = deps.record(stream, {
            data: (chunk) => chunks.push(chunk),
            stopped: () => {
              stream.getTracks().forEach((t) => t.stop())
              deps.done(chunks, rec.mimeType, discard)
            }
          })
          recorder = rec
          rec.start()
          deps.recording()
          deps.later(() => (rec.state === 'recording' ? rec.stop() : undefined), MAX_RECORDING_MS)
        })
        .catch((e: unknown) => deps.failed(e))
    },
    stop,
    cancel() {
      discard = true
      stop()
    }
  }
}
