/**
 * OfflineDataCenter — মার্কেটের জন্য অফলাইন প্রস্তুতি
 *
 * Shows sync status, allows full/incremental sync, storage info.
 * Accessible from the app's More / Settings menu.
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { useOnlineContext } from '../../contexts/OnlineContext'
import { fullSync, quickSync, getSyncStatus, type SyncProgress } from '../../lib/syncEngine'
import { clearUserData, estimateStorageKB } from '../../lib/offlineDb'
import { formatBDT } from '../../utils/formatBDT'

interface SyncStatus {
  parties: number
  transactions: number
  products: number
  cheques: number
  orders: number
  lastSyncedAt: string | null
  lastTxnSync:  string | null
  fullSyncDone: boolean
}

function fmtTime(iso: string | null): string {
  if (!iso) return 'কখনো নয়'
  const d = new Date(iso)
  return d.toLocaleString('bn-BD', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

function fmtSince(iso: string | null): string {
  if (!iso) return ''
  const diffMs = Date.now() - new Date(iso).getTime()
  const diffMin = Math.round(diffMs / 60000)
  if (diffMin < 1) return '(এইমাত্র)'
  if (diffMin < 60) return `(${diffMin} মিনিট আগে)`
  const diffH = Math.round(diffMin / 60)
  if (diffH < 24) return `(${diffH} ঘন্টা আগে)`
  return `(${Math.round(diffH / 24)} দিন আগে)`
}

export default function OfflineDataCenter() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { isOnline, status } = useOnlineContext()

  const [syncStatus, setSyncStatus]   = useState<SyncStatus | null>(null)
  const [storageKB,  setStorageKB]    = useState<number>(0)
  const [loading,    setLoading]      = useState(true)
  const [syncing,    setSyncing]      = useState(false)
  const [progress,   setProgress]     = useState<SyncProgress | null>(null)
  const [lastResult, setLastResult]   = useState<{ success: boolean; duration: number } | null>(null)
  const [clearing,   setClearing]     = useState(false)
  const [showClearConfirm, setShowClearConfirm] = useState(false)

  const refresh = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    const [st, kb] = await Promise.all([
      getSyncStatus(user.id),
      estimateStorageKB(),
    ])
    setSyncStatus(st)
    setStorageKB(kb)
    setLoading(false)
  }, [user?.id])

  useEffect(() => { refresh() }, [refresh])

  async function handleFullSync() {
    if (!user?.id || !isOnline) return
    setSyncing(true)
    setProgress(null)
    setLastResult(null)
    const result = await fullSync(user.id, p => setProgress({ ...p }))
    setLastResult({ success: result.success, duration: result.duration })
    setSyncing(false)
    await refresh()
  }

  async function handleQuickSync() {
    if (!user?.id || !isOnline) return
    setSyncing(true)
    setProgress(null)
    setLastResult(null)
    const result = await quickSync(user.id, p => setProgress({ ...p }))
    setLastResult({ success: result.success, duration: result.duration })
    setSyncing(false)
    await refresh()
  }

  async function handleClear() {
    if (!user?.id) return
    setClearing(true)
    await clearUserData(user.id)
    setShowClearConfirm(false)
    setClearing(false)
    await refresh()
  }

  const readyPct = syncStatus
    ? syncStatus.fullSyncDone ? 100 : (syncStatus.parties > 0 ? 50 : 0)
    : 0

  return (
    <MobileLayout>
      <div>

        {/* Header */}
        <div className="bg-gradient-to-br from-green-900 via-green-800 to-green-700 text-white px-4 pt-5 pb-5">
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <p className="text-[10px] text-green-200 uppercase tracking-widest font-semibold">অফলাইন</p>
              <h1 className="text-lg font-extrabold">মার্কেটের জন্য অফলাইন প্রস্তুতি</h1>
            </div>
          </div>

          {/* Readiness indicator */}
          <div className="bg-white/15 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-bold">অফলাইন প্রস্তুতি</p>
              <span className={`text-sm font-black ${readyPct === 100 ? 'text-green-300' : 'text-yellow-300'}`}>
                {readyPct}%
              </span>
            </div>
            <div className="h-2 bg-white/20 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${readyPct === 100 ? 'bg-green-400' : 'bg-yellow-400'}`}
                style={{ width: `${readyPct}%` }}
              />
            </div>
            <p className="text-xs text-green-200 mt-2">
              {readyPct === 100
                ? '✅ সম্পূর্ণ প্রস্তুত — অফলাইনে সব হিসাব দেখা যাবে'
                : '⚠️ সিঙ্ক্রোনাইজ করুন — মার্কেটে ইন্টারনেট ছাড়া ব্যবহারের জন্য'}
            </p>
          </div>
        </div>

        <div className="px-3 pt-4 pb-8 space-y-4">

          {/* Connectivity status */}
          <div className={`rounded-2xl border px-4 py-3 flex items-center gap-3 ${
            isOnline ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'
          }`}>
            <div className={`w-3 h-3 rounded-full ${isOnline ? 'bg-green-500' : 'bg-red-500'} flex-shrink-0`} />
            <div>
              <p className="text-sm font-bold">{isOnline ? 'অনলাইন' : 'অফলাইন'}</p>
              <p className="text-xs text-gray-500">
                {status === 'syncing'      && 'ডাটা আপডেট হচ্ছে…'}
                {status === 'reconnecting' && 'পুনরায় সংযোগ হচ্ছে…'}
                {status === 'slow'         && 'সংযোগ দুর্বল'}
                {status === 'no_server'    && 'সার্ভার সংযোগ নেই'}
                {status === 'auth_expired' && 'পুনরায় লগইন প্রয়োজন'}
                {status === 'offline'      && 'ইন্টারনেট সংযোগ নেই'}
                {(status === 'online')     && 'সার্ভার সক্রিয়'}
              </p>
            </div>
          </div>

          {/* Sync stats */}
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : syncStatus ? (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100">
                <p className="text-xs font-bold text-gray-500">সংরক্ষিত ডেটা</p>
              </div>
              <div className="divide-y divide-gray-50">
                <StatRow label="দোকান / গ্রাহক"   value={`${syncStatus.parties.toLocaleString('bn-BD')}টি`} />
                <StatRow label="লেনদেন রেকর্ড"    value={`${syncStatus.transactions.toLocaleString('bn-BD')}টি`} />
                <StatRow label="পণ্য তালিকা"      value={`${syncStatus.products.toLocaleString('bn-BD')}টি`} />
                <StatRow label="চেক রেকর্ড"       value={`${syncStatus.cheques.toLocaleString('bn-BD')}টি`} />
                <StatRow label="অর্ডার"            value={`${syncStatus.orders.toLocaleString('bn-BD')}টি`} />
                <StatRow label="ডিভাইস স্টোরেজ"   value={storageKB > 0 ? `${Math.round(storageKB / 1024 * 10) / 10} MB` : 'অজানা'} />
              </div>
              <div className="px-4 py-3 border-t border-gray-100 bg-gray-50">
                <p className="text-xs text-gray-500">
                  সর্বশেষ সিঙ্ক: <span className="font-semibold text-gray-700">{fmtTime(syncStatus.lastSyncedAt)}</span>
                  {' '}{fmtSince(syncStatus.lastSyncedAt)}
                </p>
              </div>
            </div>
          ) : null}

          {/* Sync progress */}
          {syncing && progress && (
            <div className="bg-blue-50 rounded-2xl border border-blue-200 px-4 py-3">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                <p className="text-sm font-bold text-blue-700">সিঙ্ক্রোনাইজ হচ্ছে…</p>
              </div>
              <p className="text-xs text-blue-500 ml-6">
                {progress.entity}: {progress.phase === 'downloading' ? 'ডাউনলোড' : progress.phase === 'storing' ? 'সংরক্ষণ' : progress.phase}
                {progress.fetched > 0 && ` (${progress.fetched.toLocaleString('bn-BD')})`}
              </p>
            </div>
          )}

          {/* Last result */}
          {lastResult && !syncing && (
            <div className={`rounded-2xl border px-4 py-3 ${lastResult.success ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
              <p className={`text-sm font-bold ${lastResult.success ? 'text-green-700' : 'text-red-700'}`}>
                {lastResult.success ? '✅ সিঙ্ক সফল' : '⚠️ সিঙ্কে সমস্যা হয়েছে'}
              </p>
              <p className="text-xs text-gray-500 mt-0.5">
                সময় লেগেছে: {(lastResult.duration / 1000).toFixed(1)} সেকেন্ড
              </p>
            </div>
          )}

          {/* Action buttons */}
          <div className="space-y-3">
            <button
              onClick={handleFullSync}
              disabled={syncing || !isOnline}
              className={`w-full py-4 rounded-2xl text-sm font-black flex items-center justify-center gap-2 transition-colors ${
                isOnline && !syncing
                  ? 'bg-green-700 text-white active:bg-green-800'
                  : 'bg-gray-100 text-gray-400 cursor-not-allowed'
              }`}
            >
              <span>🔄</span>
              <span>Sync All Authorized Data Now</span>
            </button>
            <p className="text-[10px] text-gray-400 text-center -mt-2">
              সম্পূর্ণ ডেটা ডাউনলোড করুন — প্রথমবার বা নতুন ডিভাইসে
            </p>

            <button
              onClick={handleQuickSync}
              disabled={syncing || !isOnline || !syncStatus?.fullSyncDone}
              className={`w-full py-3.5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                isOnline && !syncing && syncStatus?.fullSyncDone
                  ? 'bg-blue-50 text-blue-700 border border-blue-200 active:bg-blue-100'
                  : 'bg-gray-50 text-gray-400 border border-gray-200 cursor-not-allowed'
              }`}
            >
              <span>⚡</span>
              <span>Refresh Changed Records</span>
            </button>
            <p className="text-[10px] text-gray-400 text-center -mt-2">
              শুধুমাত্র পরিবর্তিত রেকর্ড ডাউনলোড করুন
            </p>
          </div>

          {/* Offline modules */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <p className="text-xs font-bold text-gray-500">অফলাইনে যা দেখা যাবে</p>
            </div>
            <div className="divide-y divide-gray-50">
              {[
                ['গ্রাহক তালিকা', syncStatus?.parties ? '✅' : '⚠️'],
                ['গ্রাহক লেজার', syncStatus?.transactions ? '✅' : '⚠️'],
                ['পণ্য তালিকা', syncStatus?.products ? '✅' : '⚠️'],
                ['চেক রেজিস্টার', syncStatus?.cheques ? '✅' : '⚠️'],
                ['স্টেটমেন্ট জেনারেটর', syncStatus?.transactions ? '✅' : '⚠️'],
                ['PNG/JPG রিপোর্ট', '✅'],
                ['প্রিন্ট', '✅'],
              ].map(([label, icon]) => (
                <div key={label} className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-sm text-gray-700">{label}</span>
                  <span className="text-sm">{icon}</span>
                </div>
              ))}
            </div>
            <div className="px-4 py-3 border-t border-gray-100 bg-amber-50">
              <p className="text-[10px] text-amber-700 font-semibold">
                ⚠️ নতুন এন্ট্রি, সম্পাদনা, অনুমোদন — ইন্টারনেট সংযোগ ছাড়া সম্পূর্ণ বন্ধ
              </p>
            </div>
          </div>

          {/* Clear data */}
          {!showClearConfirm ? (
            <button
              onClick={() => setShowClearConfirm(true)}
              className="w-full py-3 rounded-2xl text-sm font-semibold text-red-600 bg-red-50 border border-red-200 active:bg-red-100"
            >
              🗑️ Clear Offline Data
            </button>
          ) : (
            <div className="bg-red-50 rounded-2xl border border-red-200 p-4 space-y-3">
              <p className="text-sm font-bold text-red-700">অফলাইন ডেটা মুছে ফেলবেন?</p>
              <p className="text-xs text-red-500">
                সার্ভারের মূল রেকর্ড অপরিবর্তিত থাকবে। শুধুমাত্র এই ডিভাইসের ক্যাশ মুছবে।
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleClear}
                  disabled={clearing}
                  className="flex-1 py-2.5 bg-red-600 text-white text-sm font-bold rounded-xl active:bg-red-700"
                >
                  {clearing ? 'মুছছে…' : 'হ্যাঁ, মুছুন'}
                </button>
                <button
                  onClick={() => setShowClearConfirm(false)}
                  className="flex-1 py-2.5 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}

          {/* Security note */}
          <div className="bg-gray-50 rounded-2xl border border-gray-200 p-4">
            <p className="text-xs font-bold text-gray-500 mb-1">নিরাপত্তা নোট</p>
            <p className="text-[10px] text-gray-400 leading-relaxed">
              অফলাইন ডেটা শুধুমাত্র এই অ্যাকাউন্টের অনুমোদিত তথ্য ধারণ করে।
              লগআউট করলে ক্যাশ সরিয়ে দেওয়া হয়।
              সার্ভারের RLS নীতি সর্বদা সক্রিয় থাকে।
              অফলাইনে থাকাকালীন আর্থিক এন্ট্রি, সম্পাদনা বা অনুমোদন সম্পূর্ণ নিষিদ্ধ।
            </p>
          </div>

        </div>
      </div>
    </MobileLayout>
  )
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-4 py-2.5 flex items-center justify-between">
      <span className="text-sm text-gray-600">{label}</span>
      <span className="text-sm font-bold text-gray-800">{value}</span>
    </div>
  )
}

// Satisfy import - formatBDT is available if needed elsewhere in this file
void formatBDT
