/**
 * useOnline — returns true when the server is reachable.
 *
 * Reads window.__MA_IS_ONLINE__ (set by useConnectivity/OnlineContext).
 * Components that need richer status should use useOnlineContext() directly.
 */
import { useState, useEffect } from 'react'

declare global {
  interface Window { __MA_IS_ONLINE__: boolean }
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof window !== 'undefined' ? (window.__MA_IS_ONLINE__ ?? navigator.onLine) : true
  )

  useEffect(() => {
    // Listen for the custom event emitted by OnlineContext when status changes
    function handleChange(e: Event) {
      setOnline((e as CustomEvent<boolean>).detail)
    }
    function handleOnline()  { setOnline(window.__MA_IS_ONLINE__ ?? true) }
    function handleOffline() { setOnline(false) }

    window.addEventListener('ma:online', handleChange)
    window.addEventListener('online',  handleOnline)
    window.addEventListener('offline', handleOffline)

    // Poll the flag every 5 s as fallback
    const tid = setInterval(() => {
      setOnline(window.__MA_IS_ONLINE__ ?? navigator.onLine)
    }, 5000)

    return () => {
      window.removeEventListener('ma:online', handleChange)
      window.removeEventListener('online',  handleOnline)
      window.removeEventListener('offline', handleOffline)
      clearInterval(tid)
    }
  }, [])

  return online
}
