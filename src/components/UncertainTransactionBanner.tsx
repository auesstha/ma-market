/**
 * UncertainTransactionBanner — displayed when network was lost after submission.
 *
 * Prevents the operator from accidentally creating a duplicate by clearly
 * explaining that the previous submission's result is unknown.
 *
 * Usage:
 *   const idempotency = useIdempotency({ context: 'sale_new', verifyTable: 'transactions' })
 *   ...
 *   <UncertainTransactionBanner idempotency={idempotency} />
 */

import type { IdempotencyResult } from '../hooks/useIdempotency'
import { useOnlineContext } from '../contexts/OnlineContext'

interface Props {
  idempotency: IdempotencyResult
}

export default function UncertainTransactionBanner({ idempotency }: Props) {
  const { isOnline } = useOnlineContext()
  const { state, statusMessage, verify, reset } = idempotency

  if (state === 'idle' || state === 'committed' || state === 'failed') return null

  if (state === 'submitting') {
    return (
      <div className="fixed top-16 left-0 right-0 z-[55] px-4">
        <div className="max-w-lg mx-auto bg-blue-700 text-white rounded-2xl px-4 py-3 flex items-center gap-3 shadow-lg">
          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin flex-shrink-0" />
          <div className="text-sm font-medium">সেভ হচ্ছে…</div>
        </div>
      </div>
    )
  }

  if (state === 'uncertain') {
    return (
      <div className="fixed top-16 left-0 right-0 z-[55] px-4">
        <div className="max-w-lg mx-auto bg-orange-700 text-white rounded-2xl px-4 py-4 shadow-lg">
          <div className="flex items-start gap-3">
            <span className="text-2xl flex-shrink-0">⚠️</span>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm mb-1">এন্ট্রির ফলাফল যাচাই হচ্ছে</div>
              <div className="text-xs text-orange-100 mb-3">
                {statusMessage}
              </div>
              <div className="flex gap-2">
                {isOnline && (
                  <button
                    onClick={() => verify()}
                    className="flex-1 bg-white text-orange-700 py-2 rounded-xl text-xs font-bold active:bg-orange-50"
                  >
                    এখনই যাচাই করুন
                  </button>
                )}
                <button
                  onClick={reset}
                  className="flex-1 bg-orange-800 text-white py-2 rounded-xl text-xs font-semibold active:bg-orange-900"
                >
                  নতুন এন্ট্রি শুরু করুন
                </button>
              </div>
              {!isOnline && (
                <div className="mt-2 text-xs text-orange-200">
                  ইন্টারনেট সংযোগ পুনরায় স্থাপিত হলে স্বয়ংক্রিয়ভাবে যাচাই হবে।
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return null
}
