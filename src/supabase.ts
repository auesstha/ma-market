import { createClient } from '@supabase/supabase-js'
import { createGuardedSupabase } from './utils/mutationGuard'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY env variables')
}

/**
 * supabase — the guarded Supabase client.
 *
 * All mutations (.insert, .update, .delete, .upsert, .rpc, storage.upload)
 * return an offline error response when the server is unreachable.
 * Read queries (.select) are allowed through for offline fallback handling
 * at the component level.
 *
 * Server-side RLS and financial validation are always enforced for any
 * mutation that does reach the server.
 */
export const supabase = createGuardedSupabase(createClient(supabaseUrl, supabasePublishableKey))
