/**
 * OfflineBanner — compact persistent connectivity status indicator.
 *
 * Shown at the top of the screen. Provides Bengali status labels.
 * Does NOT block the UI — only informs and prevents mutation actions.
 */

import { useOnlineContext } from '../contexts/OnlineContext'
import type { ConnectivityStatus } from '../hooks/useConnectivity'

const STATUS_CONFIG: Record<ConnectivityStatus, {
  bg: string; text: string; dot: string; label: string; show: boolean
}> = {
  online:       { bg: '',            text: '',              dot: '',              label: '',                                      show: false },
  slow:         { bg: 'bg-amber-500', text: 'text-white',  dot: 'bg-yellow-200', label: 'সংযোগ দুর্বল — কিছু কাজ ধীরে হবে',    show: true  },
  reconnecting: { bg: 'bg-blue-600', text: 'text-white',   dot: 'bg-blue-200',   label: 'পুনরায় সংযোগ হচ্ছে…',                  show: true  },
  offline:      { bg: 'bg-red-700',  text: 'text-white',   dot: 'bg-red-300',    label: 'অফলাইন — শুধুমাত্র হিসাব দেখা যাবে',   show: true  },
  no_server:    { bg: 'bg-orange-700', text: 'text-white', dot: 'bg-orange-300', label: 'সার্ভার সংযোগ নেই — শুধুমাত্র হিসাব দেখা যাবে', show: true },
  auth_expired: { bg: 'bg-purple-700', text: 'text-white', dot: 'bg-purple-300', label: 'পুনরায় লগইন প্রয়োজন',                 show: true  },
  syncing:      { bg: 'bg-blue-700', text: 'text-white',   dot: 'bg-blue-200',   label: 'ডাটা আপডেট হচ্ছে…',                    show: true  },
}

export default function OfflineBanner() {
  let status: ConnectivityStatus = 'online'
  let lastOnline: number | null = null

  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const ctx = useOnlineContext()
    status    = ctx.status
    lastOnline = ctx.lastOnline
  } catch {
    // OnlineProvider not mounted yet — read global flag
    status = (typeof window !== 'undefined' && window.__MA_IS_ONLINE__ === false) ? 'offline' : 'online'
  }

  const cfg = STATUS_CONFIG[status]
  if (!cfg.show) return null

  const sinceMin = lastOnline ? Math.round((Date.now() - lastOnline) / 60000) : null

  return (
    <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-[60] pointer-events-none">
      <div className={`mx-3 mt-2 ${cfg.bg} ${cfg.text} text-xs font-semibold text-center py-2 px-4 rounded-2xl shadow-lg flex items-center justify-center gap-2`}>
        <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot} ${status === 'reconnecting' || status === 'syncing' ? 'animate-pulse' : ''}`} />
        <span>{cfg.label}</span>
        {sinceMin !== null && sinceMin > 0 && status !== 'reconnecting' && status !== 'syncing' && (
          <span className="opacity-70">· {sinceMin} মিনিট আগে সক্রিয় ছিল</span>
        )}
      </div>
      {(status === 'offline' || status === 'no_server') && (
        <div className="mx-3 mt-1 bg-black/70 text-white text-[10px] font-medium text-center py-1.5 px-4 rounded-xl shadow pointer-events-auto">
          ইন্টারনেট সংযোগ নেই। সর্বশেষ সংরক্ষিত হিসাব দেখানো হচ্ছে। নতুন এন্ট্রি ও সম্পাদনা বন্ধ রয়েছে।
        </div>
      )}
    </div>
  )
}
