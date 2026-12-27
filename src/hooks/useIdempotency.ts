/**
 * useIdempotency — server-side idempotency and uncertain-transaction-state protection.
 *
 * Problem this solves:
 *   The user taps "Save". The request reaches the server. The server commits
 *   the transaction. The network drops before the response arrives. The client
 *   doesn't know if the operation succeeded or not. Without protection, the
 *   operator might tap again and create a duplicate.
 *
 * Solution:
 *   1. Before submitting, generate a stable `operationId` (UUID).
 *   2. Include the `operationId` in every mutation payload.
 *   3. If the response is lost, persist the UNCERTAIN state to localStorage.
 *   4. On reconnection, query the server: "did operation X commit?"
 *   5. Only allow retry after conclusive NOT_COMMITTED confirmation.
 *
 * The server-side unique constraint on `operation_id` ensures that even if
 * the same ID is submitted twice, only one record is created.
 *
 * Usage:
 *   const { operationId, state, startSubmit, onSuccess, onError, onUncertain, reset } = useIdempotency(context)
 *
 * States:
 *   idle        — ready to submit
 *   submitting  — request in flight, UI locked
 *   committed   — server confirmed success
 *   failed      — server confirmed failure (retry allowed)
 *   uncertain   — network lost after submit; must verify before retry
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../supabase'

// ── Types ─────────────────────────────────────────────────────────────────────

export type IdempotencyState =
  | 'idle'
  | 'submitting'
  | 'committed'
  | 'failed'
  | 'uncertain'

export interface IdempotencyResult {
  /** UUID to include in the mutation payload */
  operationId: string
  /** Current state machine state */
  state: IdempotencyState
  /** Whether the submit button should be disabled */
  isLocked: boolean
  /** Call immediately before sending the request */
  startSubmit: () => void
  /** Call when server returns a success response */
  onSuccess: () => void
  /** Call when server returns a definitive error (not a network loss) */
  onError: (msg?: string) => void
  /**
   * Call when the fetch itself throws (network error, timeout).
   * Marks state as UNCERTAIN rather than failed.
   */
  onUncertain: () => void
  /** Generate a fresh operationId and reset to idle */
  reset: () => void
  /** If uncertain: re-query the server for the operation result */
  verify: () => Promise<'committed' | 'not_committed' | 'still_uncertain'>
  /** Human-readable status message for the UI */
  statusMessage: string | null
}

export interface IdempotencyOptions {
  /**
   * Context string used as the localStorage key prefix.
   * Example: "sale_new", "cheque_123_cash", "pending_rate_xyz"
   */
  context: string
  /**
   * Optional: Supabase table and column to query for verification.
   * If provided, verify() will check whether a row with operation_id exists.
   */
  verifyTable?: string
  verifyColumn?: string
}

const STORAGE_PREFIX = 'ma_idempotency_'

function generateId(): string {
  return 'op_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9)
}

function loadPersisted(context: string): { operationId: string; state: IdempotencyState } | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + context)
    if (!raw) return null
    return JSON.parse(raw)
  } catch { return null }
}

function persist(context: string, operationId: string, state: IdempotencyState) {
  try {
    if (state === 'idle' || state === 'committed' || state === 'failed') {
      sessionStorage.removeItem(STORAGE_PREFIX + context)
    } else {
      sessionStorage.setItem(STORAGE_PREFIX + context, JSON.stringify({ operationId, state }))
    }
  } catch { /* ignore */ }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useIdempotency({
  context,
  verifyTable,
  verifyColumn = 'operation_id',
}: IdempotencyOptions): IdempotencyResult {
  // Restore uncertain state from sessionStorage on mount
  const persisted = loadPersisted(context)

  const [operationId, setOperationId] = useState<string>(
    persisted?.operationId ?? generateId()
  )
  const [state, setState] = useState<IdempotencyState>(
    persisted?.state ?? 'idle'
  )
  const [statusMessage, setStatusMessage] = useState<string | null>(
    persisted?.state === 'uncertain'
      ? 'এন্ট্রিটি সেভ হয়েছে কি না যাচাই করা হচ্ছে। অনুগ্রহ করে পুনরায় এন্ট্রি দেবেন না।'
      : null
  )

  // Persist state changes
  useEffect(() => {
    persist(context, operationId, state)
  }, [context, operationId, state])

  const startSubmit = useCallback(() => {
    setState('submitting')
    setStatusMessage('সেভ হচ্ছে…')
  }, [])

  const onSuccess = useCallback(() => {
    setState('committed')
    setStatusMessage('সফলভাবে সেভ হয়েছে')
  }, [])

  const onError = useCallback((msg?: string) => {
    setState('failed')
    setStatusMessage(msg ?? 'সেভ হয়নি। আবার চেষ্টা করুন।')
  }, [])

  const onUncertain = useCallback(() => {
    setState('uncertain')
    setStatusMessage(
      'এন্ট্রিটি সেভ হয়েছে কি না যাচাই করা হচ্ছে। অনুগ্রহ করে পুনরায় এন্ট্রি দেবেন না।'
    )
  }, [])

  const reset = useCallback(() => {
    const newId = generateId()
    setOperationId(newId)
    setState('idle')
    setStatusMessage(null)
  }, [])

  const verify = useCallback(async (): Promise<'committed' | 'not_committed' | 'still_uncertain'> => {
    if (!verifyTable) return 'still_uncertain'

    try {
      const { data, error } = await supabase
        .from(verifyTable)
        .select('id')
        .eq(verifyColumn, operationId)
        .maybeSingle()

      if (error) {
        // Network still down
        return 'still_uncertain'
      }

      if (data) {
        setState('committed')
        setStatusMessage('পূর্বে সফলভাবে সেভ হয়েছিল।')
        return 'committed'
      } else {
        setState('failed')
        setStatusMessage('এন্ট্রিটি সেভ হয়নি। আবার চেষ্টা করতে পারেন।')
        return 'not_committed'
      }
    } catch {
      return 'still_uncertain'
    }
  }, [operationId, verifyTable, verifyColumn])

  // Auto-verify when coming back online from uncertain state
  useEffect(() => {
    if (state !== 'uncertain') return
    if (!verifyTable) return

    function handleOnline() {
      // Small delay to let connectivity stabilize
      setTimeout(() => { verify() }, 2000)
    }

    window.addEventListener('ma:online', handleOnline)
    // Also try immediately
    verify()

    return () => window.removeEventListener('ma:online', handleOnline)
  }, [state, verifyTable, verify])

  return {
    operationId,
    state,
    isLocked: state === 'submitting' || state === 'uncertain',
    startSubmit,
    onSuccess,
    onError,
    onUncertain,
    reset,
    verify,
    statusMessage,
  }
}

// ── Standalone guard wrapper ───────────────────────────────────────────────────

/**
 * Wraps a form submit handler with idempotency protection.
 * Catches network errors and marks state as UNCERTAIN rather than failed.
 *
 * Usage:
 *   const guardedSubmit = withIdempotencyGuard(submitFn, idempotency)
 */
export function withIdempotencyGuard<T>(
  fn: () => Promise<T>,
  guard: IdempotencyResult,
): () => Promise<T | null> {
  return async () => {
    if (guard.isLocked) return null

    guard.startSubmit()
    try {
      const result = await fn()
      guard.onSuccess()
      return result
    } catch (err: unknown) {
      // Distinguish network errors from server errors
      const isNetworkError = (
        err instanceof TypeError ||
        (err instanceof Error && err.message.includes('fetch')) ||
        (err instanceof Error && err.message === 'Failed to fetch')
      )

      if (isNetworkError) {
        guard.onUncertain()
      } else {
        guard.onError(err instanceof Error ? err.message : undefined)
      }
      return null
    }
  }
}
