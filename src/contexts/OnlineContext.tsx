/**
 * OnlineContext — provides connectivity state to all components.
 *
 * Usage:
 *   const { isOnline, status, lastOnline } = useOnlineContext()
 *
 * - isOnline: true only when server is reachable
 * - status: one of ConnectivityStatus union values
 * - setSyncing: called by sync engine to update status banner
 */

import { createContext, useContext, type ReactNode } from 'react'
import { useConnectivity, type ConnectivityState, type ConnectivityStatus } from '../hooks/useConnectivity'

interface OnlineContextValue extends ConnectivityState {
  status: ConnectivityStatus
  recheck: () => void
  setSyncing: (v: boolean) => void
}

const OnlineContext = createContext<OnlineContextValue | null>(null)

export function OnlineProvider({ children }: { children: ReactNode }) {
  const connectivity = useConnectivity()
  return (
    <OnlineContext.Provider value={connectivity}>
      {children}
    </OnlineContext.Provider>
  )
}

export function useOnlineContext(): OnlineContextValue {
  const ctx = useContext(OnlineContext)
  if (!ctx) throw new Error('useOnlineContext must be inside OnlineProvider')
  return ctx
}
