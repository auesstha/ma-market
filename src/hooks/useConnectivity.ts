/**
 * useConnectivity — reliable server-verified connectivity detection.
 *
 * navigator.onLine reports "connected to a network" — NOT "server reachable".
 * We verify by pinging the Supabase /rest/v1/ endpoint with a HEAD request.
 *
 * Status transitions:
 *   online      → server reachable, auth valid
 *   offline     → no network at all
 *   no_server   → network present but server unreachable
 *   slow        → server responded but >3 s RTT
 *   reconnecting → was offline, now checking
 *   auth_expired → server reachable but auth session expired
 *   syncing      → data sync in progress (set externally)
 */

import { useState, useEffect, useCallback, useRef } from 'react'

export type ConnectivityStatus =
  | 'online'
  | 'offline'
  | 'no_server'
  | 'slow'
  | 'reconnecting'
  | 'auth_expired'
  | 'syncing'

export interface ConnectivityState {
  status: ConnectivityStatus
  isOnline: boolean         // true only when status === 'online' or 'syncing'
  lastChecked: number       // Date.now()
  lastOnline: number | null // Date.now() when last confirmed online
  rttMs: number | null      // last server round-trip time
}

const PING_URL = `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/?apikey=${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`
const SLOW_THRESHOLD_MS = 3000
const CHECK_INTERVAL_ONLINE  = 30_000   // 30 s while online
const CHECK_INTERVAL_OFFLINE = 10_000   // 10 s while offline / reconnecting
const PING_TIMEOUT_MS        = 8_000    // 8 s ping timeout

async function pingServer(): Promise<{ ok: boolean; rttMs: number; authExpired: boolean }> {
  const start = performance.now()
  try {
    const ctrl = new AbortController()
    const tid = setTimeout(() => ctrl.abort(), PING_TIMEOUT_MS)

    const res = await fetch(PING_URL, {
      method:  'HEAD',
      cache:   'no-store',
      signal:  ctrl.signal,
    })
    clearTimeout(tid)
    const rttMs = performance.now() - start
    // 401 / 403 → auth expired
    const authExpired = res.status === 401 || res.status === 403
    return { ok: res.ok || authExpired, rttMs, authExpired }
  } catch {
    return { ok: false, rttMs: performance.now() - start, authExpired: false }
  }
}

function initialState(): ConnectivityState {
  return {
    status:      navigator.onLine ? 'reconnecting' : 'offline',
    isOnline:    false,
    lastChecked: 0,
    lastOnline:  null,
    rttMs:       null,
  }
}

/** Module-level flag read synchronously by the supabase mutation guard */
export let __MA_IS_ONLINE__ = false

export function useConnectivity(): ConnectivityState & { recheck: () => void; setSyncing: (v: boolean) => void } {
  const [state, setState] = useState<ConnectivityState>(initialState)
  const [syncing, setSyncingFlag] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const checkingRef = useRef(false)

  const check = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true

    if (!navigator.onLine) {
      setState(prev => ({
        ...prev,
        status:      'offline',
        isOnline:    false,
        lastChecked: Date.now(),
      }))
      __MA_IS_ONLINE__ = false
      if (typeof window !== 'undefined') {
        window.__MA_IS_ONLINE__ = false
        window.dispatchEvent(new CustomEvent('ma:online', { detail: false }))
      }
      checkingRef.current = false
      return
    }

    // Was offline → show reconnecting first
    setState(prev => {
      if (prev.status === 'offline' || prev.status === 'no_server') {
        return { ...prev, status: 'reconnecting' }
      }
      return prev
    })

    const { ok, rttMs, authExpired } = await pingServer()
    const now = Date.now()

    setState(prev => {
      let status: ConnectivityStatus = 'online'
      if (!ok) {
        status = 'no_server'
      } else if (authExpired) {
        status = 'auth_expired'
      } else if (rttMs > SLOW_THRESHOLD_MS) {
        status = 'slow'
      }

      // auth_expired means the server IS reachable (401 on anon ping is expected)
      const isOnline = status === 'online' || status === 'slow' || status === 'auth_expired'
      __MA_IS_ONLINE__ = isOnline
      if (typeof window !== 'undefined') {
        window.__MA_IS_ONLINE__ = isOnline
        window.dispatchEvent(new CustomEvent('ma:online', { detail: isOnline }))
      }

      return {
        status,
        isOnline,
        lastChecked: now,
        lastOnline:  isOnline ? now : prev.lastOnline,
        rttMs,
      }
    })

    checkingRef.current = false
  }, [])

  // Schedule next check
  const schedule = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      check().then(schedule)
    }, state.isOnline ? CHECK_INTERVAL_ONLINE : CHECK_INTERVAL_OFFLINE)
  }, [state.isOnline, check])

  useEffect(() => {
    check()
    const onOnline  = () => check()
    const onOffline = () => {
      __MA_IS_ONLINE__ = false
      setState(prev => ({ ...prev, status: 'offline', isOnline: false, lastChecked: Date.now() }))
    }
    window.addEventListener('online',  onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online',  onOnline)
      window.removeEventListener('offline', onOffline)
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [check])

  useEffect(() => {
    schedule()
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [schedule])

  // Overlay syncing status
  const effectiveState = syncing
    ? { ...state, status: 'syncing' as ConnectivityStatus }
    : state

  return {
    ...effectiveState,
    recheck:    () => check(),
    setSyncing: setSyncingFlag,
  }
}
