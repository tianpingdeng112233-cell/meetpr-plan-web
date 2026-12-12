import { createContext, useState, type ReactNode } from 'react'
import type { Rect } from './replyBoxLayout'

export type ReplyVideoRect = Rect & { fullHeight: number; workspaceLeft: number; undockedLeft: number }
export const ReplyVideoLayout = createContext<{
  video: ReplyVideoRect | null
  reportVideo: (rect: ReplyVideoRect | null) => void
  reserved: number
  reserve: (height: number) => void
}>({ video: null, reportVideo: () => {}, reserved: 0, reserve: () => {} })

export function ReplyVideoLayoutProvider({ children }: { children: ReactNode }) {
  const [video, reportVideo] = useState<ReplyVideoRect | null>(null)
  const [reserved, reserve] = useState(0)
  return <ReplyVideoLayout.Provider value={{ video, reportVideo, reserved, reserve }}>{children}</ReplyVideoLayout.Provider>
}
