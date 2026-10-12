// Queue wiring. The transcript and pure queue policy own hold/resume decisions.

import { useEffect, useRef } from 'react'
import { canDrainQueue } from './chat-queue'
import type { UseChat } from './useChat'
import type { GatewayInfo } from './useGateway'

export function useSendQueued(
  chat: UseChat,
  gateway: Pick<GatewayInfo, 'state' | 'modelId'>,
  send: (text: string) => Promise<boolean>
) {
  const sending = useRef(false)
  const sendRef = useRef(send)
  sendRef.current = send
  const { busy, queueHold, queue, takeNext, enqueue, queueSignal } = chat
  const { state, modelId } = gateway
  useEffect(() => {
    if (state === 'down') {
      queueSignal('unreachable')
    }
  }, [state, queueSignal])
  useEffect(() => {
    if (
      !canDrainQueue(
        { busy, queueHold, queue },
        state === 'up' && Boolean(modelId),
        sending.current
      )
    ) {
      return
    }
    const text = takeNext()
    if (text) {
      sending.current = true
      void sendRef
        .current(text)
        .then((sent) => {
          if (!sent) {
            queueSignal('error')
            enqueue(text)
          }
        })
        .catch(() => {
          queueSignal('error')
          enqueue(text)
        })
        .finally(() => {
          sending.current = false
        })
    }
  }, [busy, queueHold, state, modelId, queue, takeNext, enqueue, queueSignal])
}
