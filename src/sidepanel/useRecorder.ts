// Voice input: record from the mic, transcribe on the desktop (whisper), hand back text.
// A shell (excluded from coverage); the audio format and request validation are tested in
// shared/bridge/media-validation + shared/messaging.
//
// Chrome's side panel cannot show the microphone permission prompt, so a first denial opens
// a one-time extension page that asks in a normal tab. After that the panel records directly.
// Audio goes to Desktop through the paired, sealed bridge.

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import type { TranscribeResult } from '@shared/messaging/contracts'
import { createRecordingControl, type RecordingControl } from '@shared/voice/recording'
import { rpc } from './rpc'

export type RecorderState = 'idle' | 'recording' | 'transcribing'

export interface Recorder {
  readonly state: RecorderState
  readonly error: string | null
  start(): void
  /** Stop and transcribe. */
  stop(): void
  /** Stop and discard. */
  cancel(): void
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function useRecorder(onText: (text: string) => void): Recorder {
  const [state, setState] = useState<RecorderState>('idle')
  const [error, setError] = useState<string | null>(null)

  const finish = useCallback(
    async (chunks: Blob[], type: string, discarded: boolean) => {
      if (discarded || chunks.length === 0) {
        setState('idle')
        return
      }
      setState('transcribing')
      // Strip codec parameters Chrome adds that the validator does not list, e.g.
      // "audio/webm;codecs=opus" is fine but some builds emit "audio/webm;codecs=\\"opus\\"".
      const blob = new Blob(chunks, { type: type.split(';')[0] ?? type })
      const audio = await blobToDataUrl(blob)
      const result = await rpc<TranscribeResult>({ type: 'transcribe', audio })
      setState('idle')
      if (result?.ok && result.value) {
        onText(result.value)
      } else {
        setError(
          result?.ok ? 'No speech was heard.' : (result?.error.message ?? 'Could not transcribe.')
        )
      }
    },
    [onText]
  )
  const latestFinish = useRef(finish)
  latestFinish.current = finish

  // Made per mount, and disposed on unmount so no stream outlives the panel (also under
  // StrictMode's mount, unmount, mount).
  const control = useRef<RecordingControl | null>(null)
  useEffect(() => {
    const owned = createRecordingControl({
      request: () => navigator.mediaDevices.getUserMedia({ audio: true }),
      record: (stream, events) => {
        const rec = new MediaRecorder(stream as MediaStream)
        rec.ondataavailable = (e) => events.data(e.data)
        rec.onstop = () => events.stopped()
        return rec
      },
      later: (run, ms) => void setTimeout(run, ms),
      recording: () => setState('recording'),
      done: (chunks, type, discarded) => void latestFinish.current(chunks, type, discarded),
      failed: (e) => {
        if ((e as { name?: string }).name === 'NotFoundError') {
          setError('No microphone found.')
          return
        }
        setError('Allow microphone access in the tab that just opened, then try again.')
        void browser.tabs.create({ url: browser.runtime.getURL('src/permissions/index.html') })
      }
    })
    control.current = owned
    return () => {
      control.current = null
      owned.dispose()
    }
  }, [])

  const start = useCallback(() => {
    setError(null)
    control.current?.start()
  }, [])
  const stop = useCallback(() => control.current?.stop(), [])
  const cancel = useCallback(() => control.current?.cancel(), [])

  return { state, error, start, stop, cancel }
}
