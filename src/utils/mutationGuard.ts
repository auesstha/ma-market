/**
 * mutationGuard — centralized online-only protection for all business mutations.
 *
 * This module exports:
 *   1. `createGuardedSupabase(client)` — wraps a Supabase client so that
 *      .from().insert/update/delete/upsert() and .rpc() return an offline
 *      error response (matching Supabase error format) when the server is
 *      unreachable. This covers ALL mutation paths regardless of which
 *      component initiates them.
 *
 *   2. `requireOnline()` — throws an OfflineError for use in form submit
 *      handlers as an early-exit guard.
 *
 *   3. `OFFLINE_ERROR` — the standard error returned from guarded mutations.
 *
 * The guard reads `window.__MA_IS_ONLINE__` which is set by useConnectivity.
 * This flag is updated within 8 s of connectivity change.
 *
 * Server-side RLS and financial validation are ALWAYS preserved — the guard
 * only prevents the client from sending mutations when it knows the server
 * is unreachable.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

declare global {
  interface Window { __MA_IS_ONLINE__: boolean }
}

// Initialize to navigator.onLine — will be corrected by useConnectivity
if (typeof window !== 'undefined' && window.__MA_IS_ONLINE__ === undefined) {
  window.__MA_IS_ONLINE__ = navigator.onLine
}

export class OfflineError extends Error {
  readonly code = 'OFFLINE'
  constructor() {
    super('ইন্টারনেট সংযোগ নেই। এই কাজটি করতে ইন্টারনেট সংযোগ প্রয়োজন।')
    this.name = 'OfflineError'
  }
}

export const OFFLINE_ERROR = {
  message: 'ইন্টারনেট সংযোগ নেই। এই কাজটি করতে ইন্টারনেট সংযোগ প্রয়োজন।',
  details: '',
  hint:    '',
  code:    'OFFLINE',
} as const

/** Throws OfflineError if the server is currently unreachable. */
export function requireOnline(): void {
  if (!window.__MA_IS_ONLINE__) {
    throw new OfflineError()
  }
}

/** Returns true if online (read the flag synchronously). */
export function isOnlineNow(): boolean {
  return window.__MA_IS_ONLINE__ === true
}

// ── Mutation method names that must be guarded ────────────────────────────────

const MUTATION_METHODS = new Set([
  'insert', 'update', 'delete', 'upsert',
])

/**
 * Wraps a PostgrestQueryBuilder so that mutation methods return an offline
 * error response instead of reaching the server.
 */
function wrapBuilder(builder: Record<string, unknown>): Record<string, unknown> {
  return new Proxy(builder, {
    get(target, prop: string | symbol) {
      const value = Reflect.get(target, prop, target)

      if (typeof prop === 'string' && MUTATION_METHODS.has(prop)) {
        return (...args: unknown[]) => {
          if (!window.__MA_IS_ONLINE__) {
            return Promise.resolve({ data: null, error: OFFLINE_ERROR, status: 503, statusText: 'Offline' })
          }
          // Preserve `this` so internal builder state is intact
          return Reflect.apply(value as (...a: unknown[]) => unknown, target, args)
        }
      }

      // Chain: .select(), .eq(), .order(), .range() etc. — wrap recursively
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          // Preserve `this` — critical for PostgREST's cloneRequestState etc.
          const result = Reflect.apply(value as (...a: unknown[]) => unknown, target, args)
          if (result && typeof result === 'object' && !Array.isArray(result) && !(result instanceof Promise)) {
            return wrapBuilder(result as Record<string, unknown>)
          }
          return result
        }
      }

      return value
    },
  })
}

/**
 * Creates a guarded version of the Supabase client.
 * Wraps `.from()` and `.rpc()` to intercept mutations when offline.
 */
export function createGuardedSupabase<T extends SupabaseClient>(client: T): T {
  return new Proxy(client, {
    get(target, prop: string) {
      if (prop === 'from') {
        return (tableName: string) => {
          const builder = (target.from as unknown as (t: string) => Record<string, unknown>)(tableName)
          return wrapBuilder(builder)
        }
      }

      if (prop === 'rpc') {
        return (fn: string, params?: Record<string, unknown>, options?: Record<string, unknown>) => {
          if (!window.__MA_IS_ONLINE__) {
            return Promise.resolve({ data: null, error: OFFLINE_ERROR, status: 503, statusText: 'Offline' })
          }
          return (target.rpc as (f: string, p?: Record<string, unknown>, o?: Record<string, unknown>) => unknown)(fn, params, options)
        }
      }

      if (prop === 'storage') {
        const storage = target.storage
        // Wrap storage.from().upload() etc.
        return new Proxy(storage, {
          get(storageTarget, storageProp: string) {
            if (storageProp === 'from') {
              return (bucket: string) => {
                const bucket_obj = (storageTarget.from as unknown as (b: string) => Record<string, unknown>)(bucket)
                return new Proxy(bucket_obj, {
                  get(bTarget, bProp: string) {
                    if (['upload', 'update', 'remove', 'move', 'copy'].includes(bProp)) {
                      return (...args: unknown[]) => {
                        if (!window.__MA_IS_ONLINE__) {
                          return Promise.resolve({ data: null, error: { message: OFFLINE_ERROR.message } })
                        }
                        return (bTarget[bProp] as (...a: unknown[]) => unknown)(...args)
                      }
                    }
                    return bTarget[bProp]
                  },
                })
              }
            }
            return (storageTarget as unknown as Record<string, unknown>)[storageProp]
          },
        })
      }

      return (target as unknown as Record<string, unknown>)[prop]
    },
  }) as T
}
