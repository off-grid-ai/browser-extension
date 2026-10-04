// Read-aloud: ask the desktop's Kokoro voice for audio and play it. A shell (excluded from
// coverage); markdown stripping happens in the worker, voice and speed come from prefs.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { SpeakResult } from '@shared/messaging/contracts'
import type { Prefs } from '@shared/prefs/prefs'
import { rpc } from './rpc'

export interface Speech {
  /** Key of the message being spoken (or loading), null when silent. */
  readonly speaking: string | null
  readonly loading: boolean
  toggle(key: string, text: string): void
  stop(): void
  readonly error: string | null
}

export function useSpeech(prefs: Prefs): Speech {
  const [speaking, setSpeaking] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const request = useRef(0)

  const stop = useCallback(() => {
    request.current++
    audio.current?.pause()
    audio.current = null
    setSpeaking(null)
    setLoading(false)
  }, [])

  useEffect(() => stop, [stop])

  const toggle = useCallback(
    (key: string, text: string) => {
      if (speaking === key) {
        stop()
        return
      }
      stop()
      const ticket = ++request.current
      setSpeaking(key)
      setLoading(true)
      setError(null)
      void rpc<SpeakResult>({
        type: 'speak',
        text,
        ...(prefs.voice ? { voice: prefs.voice } : {})
      }).then((result) => {
        if (ticket !== request.current) {
          return
        }
        setLoading(false)
        if (!result?.ok) {
          setSpeaking(null)
          setError(result?.error.message ?? 'Read aloud is not available.')
          return
        }
        const player = new Audio(result.value)
        player.playbackRate = prefs.speechRate
        player.onended = () => setSpeaking((current) => (current === key ? null : current))
        audio.current = player
        void player.play().catch(() => setSpeaking(null))
      })
    },
    [speaking, stop, prefs.voice, prefs.speechRate]
  )

  return { speaking, loading, toggle, stop, error }
}
