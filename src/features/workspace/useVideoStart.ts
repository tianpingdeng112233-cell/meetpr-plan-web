import { useLayoutEffect, useRef } from 'react'
import { beginOperation, type CoachOperation } from './coachOperation'

// One manual playback start per opened clip. Neither autoplay, scrubbing
// nor later pause/resume cycles count as new requests.
export function useVideoStart(student_id: string, attachment_id?: string) {
  const requested = useRef(false)
  const current = useRef<CoachOperation>()
  function finish(stage: 'failed' | 'exit' | 'first_frame' | 'blocked', operation = current.current) {
    if (!operation || current.current !== operation) return
    current.current = undefined
    if (stage !== 'first_frame') requested.current = false
    operation.finish('video', stage)
  }
  useLayoutEffect(() => {
    requested.current = false
    return () => finish('exit')
  }, [student_id, attachment_id])
  return {
    play(video: HTMLVideoElement) {
      if (!requested.current && attachment_id) {
        requested.current = true
        current.current = beginOperation({ student_id, attachment_id })
        current.current?.record('video', 'click')
      }
      const operation = current.current
      void video.play()?.catch(error => {
        if (error?.name === 'AbortError' || video.error) return // Source renewal owns the terminal outcome.
        if (operation) finish(error?.name === 'NotAllowedError' ? 'blocked' : 'failed', operation)
      })
    },
    playing(video: HTMLVideoElement) {
      const operation = current.current
      if (!operation) return
      // Do not mistake metadata, a preloaded poster or play() for a frame.
      if (typeof video.requestVideoFrameCallback === 'function') {
        video.requestVideoFrameCallback(() => finish('first_frame', operation))
      } else if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        finish('first_frame', operation)
      }
    },
    finish,
  }
}
