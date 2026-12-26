/**
 * UpdatePrompt — shows a banner when a new service worker is waiting.
 * Clicking "আপডেট করুন" sends SKIP_WAITING to the SW and reloads.
 */
import { useRegisterSW } from 'virtual:pwa-register/react'

export default function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegistered(r: ServiceWorkerRegistration | undefined) {
      // Check for updates every 60 minutes
      if (r) setInterval(() => r.update(), 60 * 60 * 1000)
    },
  })

  if (!needRefresh) return null

  return (
    <div className="fixed bottom-20 left-4 right-4 z-50 bg-green-800 text-white rounded-2xl shadow-xl px-4 py-3 flex items-center justify-between gap-3">
      <div className="text-sm">
        <p className="font-semibold">নতুন আপডেট পাওয়া গেছে!</p>
        <p className="text-green-200 text-xs">আপডেট নিতে ক্লিক করুন</p>
      </div>
      <button
        onClick={() => updateServiceWorker(true)}
        className="bg-white text-green-800 font-semibold text-sm px-4 py-2 rounded-xl flex-shrink-0"
      >
        আপডেট করুন
      </button>
    </div>
  )
}
