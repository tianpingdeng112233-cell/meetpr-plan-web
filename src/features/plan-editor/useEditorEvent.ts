import { useCallback, useLayoutEffect, useRef } from 'react'

/** Stable DOM event handler. Invoke only in response to an event, after commit. */
export function useEditorEvent<Args extends unknown[], Result>(handler: (...args: Args) => Result) {
  const latest = useEditorEventRef(handler)
  return useCallback((...args: Args) => latest.current(...args), [])
}

/** Share a group of event bindings with memoized rows. Never read during render. */
export function useEditorEventRef<T>(value: T) {
  const latest = useRef(value)
  useLayoutEffect(() => { latest.current = value }, [value])
  return latest
}
