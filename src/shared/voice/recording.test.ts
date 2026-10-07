import { describe, expect, it } from 'vitest'
import {
  createRecordingControl,
  MAX_RECORDING_MS,
  type RecorderEvents,
  type RecordingDeps
} from './recording'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

// The browser's mic and MediaRecorder are the boundary: fakes that record what was stopped.
function fakeMic() {
  const requests: Array<{ resolve: () => void; reject: (e: unknown) => void }> = []
  const tracks: Array<{ stopped: boolean }> = []
  const recorders: Array<{ state: string; events: RecorderEvents }> = []
  const timers: Array<{ run: () => void; ms: number }> = []
  const transcripts: Blob[][] = []
  const discarded: number[] = []
  const failures: unknown[] = []
  let recordingCalls = 0
  const deps: RecordingDeps = {
    request: () =>
      new Promise((resolve, reject) => {
        const track = { stopped: false }
        tracks.push(track)
        requests.push({
          resolve: () => resolve({ getTracks: () => [{ stop: () => (track.stopped = true) }] }),
          reject
        })
      }),
    record: (_stream, events) => {
      const rec = {
        state: 'inactive',
        mimeType: 'audio/webm',
        start() {
          rec.state = 'recording'
          events.data(new Blob(['synthetic audio']))
        },
        stop() {
          if (rec.state === 'recording') {
            rec.state = 'inactive'
            events.stopped()
          }
        }
      }
      recorders.push({
        get state() {
          return rec.state
        },
        events
      })
      return rec
    },
    later: (run, ms) => void timers.push({ run, ms }),
    recording: () => void recordingCalls++,
    done: (chunks, _type, wasDiscarded) =>
      wasDiscarded ? void discarded.push(chunks.length) : void transcripts.push(chunks),
    failed: (e) => void failures.push(e)
  }
  return {
    deps,
    requests,
    tracks,
    recorders,
    timers,
    transcripts,
    discarded,
    failures,
    recordingCalls: () => recordingCalls,
    /** Every recording that is still going runs out its time limit. */
    expire: () => timers.forEach((t) => t.run())
  }
}

describe('createRecordingControl', () => {
  it('records, and Stop hands on one recording and frees the mic', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    mic.requests[0]!.resolve()
    await tick()
    expect(mic.recordingCalls()).toBe(1)
    expect(mic.timers[0]?.ms).toBe(MAX_RECORDING_MS)
    control.stop()
    expect(mic.transcripts).toHaveLength(1)
    expect(mic.tracks.every((t) => t.stopped)).toBe(true)
  })

  it('two clicks while the mic is asked: one recording, every track stopped, one transcript', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    control.start()
    mic.requests.forEach((r) => r.resolve())
    await tick()
    control.stop()
    mic.expire()
    expect(mic.tracks.length).toBeGreaterThan(0)
    expect(mic.tracks.every((t) => t.stopped)).toBe(true)
    expect(mic.transcripts).toHaveLength(1)
  })

  it('a stream that arrives after Cancel is let go, and a new start records', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    control.cancel()
    control.start()
    mic.requests.forEach((r) => r.resolve())
    await tick()
    expect(mic.recordingCalls()).toBe(1)
    control.stop()
    mic.expire()
    expect(mic.tracks.every((t) => t.stopped)).toBe(true)
    expect(mic.transcripts).toHaveLength(1)
  })

  it('Cancel discards what was recorded', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    mic.requests[0]!.resolve()
    await tick()
    control.cancel()
    expect(mic.transcripts).toHaveLength(0)
    expect(mic.discarded).toEqual([1])
  })

  it('closing the panel stops every stream it owns, even one still on its way', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    mic.requests[0]!.resolve()
    await tick()
    control.dispose()
    expect(mic.tracks[0]?.stopped).toBe(true)

    const pending = createRecordingControl(mic.deps)
    pending.start()
    pending.dispose()
    mic.requests[1]!.resolve()
    await tick()
    expect(mic.tracks.every((t) => t.stopped)).toBe(true)
    expect(mic.recordingCalls()).toBe(1)
    expect(mic.transcripts).toHaveLength(0)
  })

  it('a refused mic is reported, and the next click asks again', async () => {
    const mic = fakeMic()
    const control = createRecordingControl(mic.deps)
    control.start()
    mic.requests[0]!.reject({ name: 'NotAllowedError' })
    await tick()
    expect(mic.failures).toEqual([{ name: 'NotAllowedError' }])
    control.start()
    expect(mic.requests).toHaveLength(2)
  })
})
