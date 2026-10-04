// Voice input: record from the mic, transcribe on the desktop (whisper), hand back text.
// A shell (excluded from coverage); the audio format and request validation are tested in
// shared/capabilities + shared/messaging.
//
// Chrome's side panel cannot show the microphone permission prompt, so a first denial opens
// a one-time extension page that asks in a normal tab. After that the panel records directly.
// Audio goes to the desktop over loopback and nowhere else.

import { useCallback, useRef, useState } from 'react'
import browser from 'webextension-polyfill'
import type { TranscribeResult } from '@shared/messaging/contracts'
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

const MAX_RECORDING_MS = 120_000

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
  const recorder = useRef<MediaRecorder | null>(null)
  const discard = useRef(false)

  const finish = useCallback(
    async (chunks: Blob[], type: string) => {
      if (discard.current || chunks.length === 0) {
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

  const start = useCallback(() => {
    setError(null)
    discard.current = false
    void navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        const rec = new MediaRecorder(stream)
        const chunks: Blob[] = []
        rec.ondataavailable = (e) => chunks.push(e.data)
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop())
          void finish(chunks, rec.mimeType)
        }
        recorder.current = rec
        rec.start()
        setState('recording')
        setTimeout(() => (rec.state === 'recording' ? rec.stop() : undefined), MAX_RECORDING_MS)
      })
      .catch((e: unknown) => {
        if ((e as { name?: string }).name === 'NotFoundError') {
          setError('No microphone found.')
          return
        }
        setError('Allow microphone access in the tab that just opened, then try again.')
        void browser.tabs.create({ url: browser.runtime.getURL('src/permissions/index.html') })
      })
  }, [finish])

  const stop = useCallback(() => {
    recorder.current?.stop()
    recorder.current = null
  }, [])

  const cancel = useCallback(() => {
    discard.current = true
    stop()
  }, [stop])

  return { state, error, start, stop, cancel }
}
