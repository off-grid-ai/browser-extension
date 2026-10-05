// Follow the stream while the reader is at the bottom; otherwise offer "Scroll to latest
// message". Opening a chat or sending a message brings the reader back down. The rule is
// shared/chat/scroll-follow.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import { isPinned } from '@shared/chat/scroll-follow'

export function useFollowBottom(content: unknown, rejoin: unknown) {
  const area = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)

  const toLatest = useCallback(() => {
    pinned.current = true
    setAway(false)
    end.current?.scrollIntoView({ block: 'end' })
  }, [])

  const onScroll = useCallback(() => {
    if (area.current) {
      pinned.current = isPinned(area.current)
      setAway(!pinned.current)
    }
  }, [])

  // A chat opened, or a message sent: back to the bottom.
  useEffect(toLatest, [rejoin, toLatest])

  // New content: follow only while at the bottom.
  useEffect(() => {
    if (pinned.current) {
      end.current?.scrollIntoView({ block: 'end' })
    }
  }, [content])

  return { area, end, onScroll, away, toLatest }
}
