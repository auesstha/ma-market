import { useState } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../supabase'
import {
  exportToExcel, exportToCSV,
  type SheetRow,
} from '../../utils/exportUtils'
import { exportWorkingAccounts, type WorkingAccountsOptions } from '../../utils/workingAccountsExport'
import { exportRestorableBackup } from '../../utils/restorableBackupExport'

// ── Individual table definitions (advanced section) ───────────────────────────

interface RawTableDef {
  key: string; label: string; table: string
  filter?: { column: string; value: unknown }
  sheetName: string
}

const RAW_TABLES: RawTableDef[] = [
  { key: 'transactions',         label: 'লেনদেন',              table: 'transactions',         filter: { column: 'is_deleted', value: false }, sheetName: 'Transactions' },
  { key: 'production_log',       label: 'উৎপাদন লগ',          table: 'production_log',        sheetName: 'Production' },
  { key: 'bhatti_log',           label: 'ভাট্টি লগ',           table: 'bhatti_log',            sheetName: 'Bhatti' },
  { key: 'parties',              label: 'পক্ষসমূহ',            table: 'parties',               sheetName: 'Parties' },
  { key: 'products',             label: 'পণ্য',                table: 'products',              sheetName: 'Products' },
  { key: 'materials',            label: 'কাঁচামাল',            table: 'materials',             sheetName: 'Materials' },
  { key: 'workers',              label: 'শ্রমিক',              table: 'workers',               sheetName: 'Workers' },
  { key: 'salary_history',       label: 'বেতন ইতিহাস',         table: 'salary_history',        sheetName: 'Salary' },
  { key: 'attendance_weekly',    label: 'সাপ্তাহিক হাজিরা',    table: 'attendance_weekly',     sheetName: 'Attendance' },
  { key: 'outside_labour_bills', label: 'বাইরের শ্রম বিল',     table: 'outside_labour_bills',  sheetName: 'LabourBills' },
  { key: 'trips',                label: 'ট্রিপ',               table: 'trips',                 sheetName: 'Trips' },
  { key: 'loans',                label: 'ঋণ',                  table: 'loans',                 sheetName: 'Loans' },
  { key: 'assets',               label: 'সম্পদ',               table: 'assets',                sheetName: 'Assets' },
  { key: 'expense_items',        label: 'ব্যয়ের আইটেম',        table: 'expense_items',         sheetName: 'Expenses' },
  { key: 'payment_accounts',     label: 'হিসাব',               table: 'payment_accounts',      sheetName: 'Accounts' },
  { key: 'cost_centers',         label: 'কস্ট সেন্টার',         table: 'cost_centers',          sheetName: 'CostCenters' },
]

type Status = 'idle' | 'loading' | 'done' | 'error'

const DATE_RANGES = [
  { key: 'all',    label: 'সম্পূর্ণ' },
  { key: 'month',  label: 'এই মাস' },
  { key: 'week',   label: 'এই সপ্তাহ' },
  { key: 'today',  label: 'আজ' },
  { key: 'custom', label: 'নির্ধারিত' },
]

function getDateRange(key: string): WorkingAccountsOptions {
  const now = new Date()
  const dhakaDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  if (key === 'today') return { dateFrom: dhakaDate, dateTo: dhakaDate }
  if (key === 'week') {
    const d = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
    const dow = d.getDay()
    const satOffset = dow === 6 ? 0 : -(dow + 1)
    const sat = new Date(d); sat.setDate(d.getDate() + satOffset)
    const fri = new Date(sat); fri.setDate(sat.getDate() + 6)
    return { dateFrom: sat.toLocaleDateString('en-CA'), dateTo: fri.toLocaleDateString('en-CA') }
  }
  if (key === 'month') {
    const d = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
    const first = new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')
    const last  = new Date(d.getFullYear(), d.getMonth() + 1, 0).toLocaleDateString('en-CA')
    return { dateFrom: first, dateTo: last }
  }
  return {}
}

export default function BackupExport() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  // Excel working accounts state
  const [waStatus,   setWaStatus]   = useState<Status>('idle')
  const [waLog,      setWaLog]      = useState<string[]>([])
  const [waRange,    setWaRange]    = useState('all')
  const [waDateFrom, setWaDateFrom] = useState('')
  const [waDateTo,   setWaDateTo]   = useState('')

  // Restorable JSON backup state
  const [jsonStatus, setJsonStatus] = useState<Status>('idle')
  const [jsonLog,    setJsonLog]    = useState<string[]>([])

  // Individual table export state
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [rowStatus,    setRowStatus]    = useState<Record<string, Status>>({})

  function addWaLog(msg: string)   { setWaLog(prev  => [msg, ...prev.slice(0, 49)]) }
  function addJsonLog(msg: string) { setJsonLog(prev => [msg, ...prev.slice(0, 29)]) }

  // ── Handlers ──────────────────────────────────────────────────────────────────

  async function handleWorkingAccounts() {
    setWaStatus('loading'); setWaLog([])
    try {
      const opts: WorkingAccountsOptions = waRange === 'custom'
        ? { dateFrom: waDateFrom || undefined, dateTo: waDateTo || undefined }
        : getDateRange(waRange)
      await exportWorkingAccounts(opts, addWaLog)
      setWaStatus('done')
      setTimeout(() => setWaStatus('idle'), 5000)
    } catch (e) {
      addWaLog(`❌ ব্যর্থ: ${(e as Error).message}`)
      setWaStatus('error')
      setTimeout(() => setWaStatus('idle'), 5000)
    }
  }

  async function handleRestorableBackup() {
    setJsonStatus('loading'); setJsonLog([])
    try {
      await exportRestorableBackup(profile?.email ?? '', addJsonLog)
      setJsonStatus('done')
      setTimeout(() => setJsonStatus('idle'), 5000)
    } catch (e) {
      addJsonLog(`❌ ব্যর্থ: ${(e as Error).message}`)
      setJsonStatus('error')
      setTimeout(() => setJsonStatus('idle'), 5000)
    }
  }

  async function handleRowExport(def: RawTableDef, format: 'excel' | 'csv') {
    const k = def.key + format
    setRowStatus(s => ({ ...s, [k]: 'loading' }))
    try {
      let q = supabase.from(def.table).select('*')
      if (def.filter) q = q.eq(def.filter.column, def.filter.value)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
      if (format === 'excel') exportToExcel(data as SheetRow[], `ama_${def.key}_${dateStr}`, def.sheetName)
      else exportToCSV(data as SheetRow[], `ama_${def.key}_${dateStr}`)
      setRowStatus(s => ({ ...s, [k]: 'done' }))
      setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 2500)
    } catch {
      setRowStatus(s => ({ ...s, [k]: 'error' }))
      setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 3000)
    }
  }

  function btnLabel(st: Status, idle: string, loading: string): string {
    if (st === 'loading') return loading
    if (st === 'done')    return '✓ সম্পন্ন'
    if (st === 'error')   return '✗ ত্রুটি — আবার চেষ্টা'
    return idle
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* Header */}
      <div className="bg-blue-900 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-extrabold">ব্যাকআপ কেন্দ্র</h1>
            <p className="text-xs text-blue-200">ডেটা সুরক্ষা ও পুনরুদ্ধার</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-10">

        {/* ── BACKUP 1: Excel হিসাব রিপোর্ট ──────────────────────────────── */}
        <div className="rounded-2xl overflow-hidden shadow-md border border-green-200">
          {/* Card header */}
          <div className="bg-green-700 px-4 py-3 flex items-center gap-3">
            <span className="text-2xl">📒</span>
            <div className="flex-1">
              <p className="text-white font-extrabold text-sm">ব্যাকআপ ১ — হিসাব রিপোর্ট (Excel)</p>
              <p className="text-green-200 text-[11px]">মানব-পাঠযোগ্য · বাংলা হেডিং · চলমান ব্যালেন্স সূত্র</p>
            </div>
          </div>

          <div className="bg-white px-4 py-3 space-y-3">

            {/* What's inside */}
            <div className="bg-green-50 rounded-xl px-3 py-2.5 space-y-1">
              <p className="text-[11px] font-bold text-green-800 mb-1">এই ব্যাকআপে থাকবে:</p>
              {[
                'নগদ বই + ব্যাংক বই (চলমান ব্যালেন্স সূত্র সহ)',
                'ক্রয় ও বিক্রয় রেজিস্টার — নাম সহ',
                'সরবরাহকারী ও ক্রেতা লেজার',
                'পণ্য ও কাঁচামাল মজুদ',
                'উৎপাদন, ভাট্টি, মজুরি, পরিবহন, খরচ',
                'ঋণ, সম্পদ, অমীমাংসিত দর, মাস্টার ডেটা',
              ].map((t, i) => (
                <p key={i} className="text-[11px] text-green-700">✓ {t}</p>
              ))}
            </div>

            {/* Access gate */}
            {!isSuperAdmin ? (
              <div className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 flex items-center gap-2">
                <span className="text-lg">🔒</span>
                <p className="text-xs text-gray-500">শুধুমাত্র অ্যাডমিন ব্যবহার করতে পারবেন</p>
              </div>
            ) : (
              <>
                {/* Date range */}
                <div>
                  <p className="text-xs font-semibold text-gray-600 mb-2">সময়কাল</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {DATE_RANGES.map(r => (
                      <button
                        key={r.key}
                        onClick={() => setWaRange(r.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          waRange === r.key
                            ? 'bg-green-700 text-white border-green-700'
                            : 'bg-white text-gray-600 border-gray-200'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  {waRange === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">শুরু</label>
                        <input type="date" value={waDateFrom} onChange={e => setWaDateFrom(e.target.value)}
                          className="w-full text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-green-400" />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">শেষ</label>
                        <input type="date" value={waDateTo} onChange={e => setWaDateTo(e.target.value)}
                          className="w-full text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-green-400" />
                      </div>
                    </div>
                  )}
                </div>

                {/* Download button */}
                <button
                  onClick={handleWorkingAccounts}
                  disabled={waStatus === 'loading'}
                  className="w-full bg-green-700 text-white text-sm font-bold py-3 rounded-xl active:bg-green-800 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {waStatus === 'loading' && (
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  {btnLabel(waStatus, '📥 Excel ব্যাকআপ ডাউনলোড', 'তৈরি হচ্ছে…')}
                </button>

                {/* Progress log */}
                {waLog.length > 0 && (
                  <div className="bg-gray-900 rounded-xl p-3 max-h-32 overflow-y-auto">
                    {waLog.map((line, i) => (
                      <p key={i} className="text-[10px] text-green-300 font-mono leading-relaxed">{line}</p>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── BACKUP 2: পুনরুদ্ধারযোগ্য JSON ────────────────────────────── */}
        <div className="rounded-2xl overflow-hidden shadow-md border border-blue-200">
          {/* Card header */}
          <div className="bg-blue-800 px-4 py-3 flex items-center gap-3">
            <span className="text-2xl">🗄️</span>
            <div className="flex-1">
              <p className="text-white font-extrabold text-sm">ব্যাকআপ ২ — পুনরুদ্ধারযোগ্য (JSON)</p>
              <p className="text-blue-200 text-[11px]">সব টেবিলের কাঁচা ডেটা · /admin/import দিয়ে পুনরায় চালু করুন</p>
            </div>
          </div>

          <div className="bg-white px-4 py-3 space-y-3">

            {/* What's inside */}
            <div className="bg-blue-50 rounded-xl px-3 py-2.5 space-y-1">
              <p className="text-[11px] font-bold text-blue-800 mb-1">এই ব্যাকআপে থাকবে:</p>
              {[
                'সমস্ত লেনদেন (মুছে ফেলাসহ) — পূর্ণ রেকর্ড',
                'সমস্ত পক্ষ, পণ্য, কাঁচামাল, হিসাব',
                'উৎপাদন, ভাট্টি, হাজিরা, শ্রমিক',
                'ঋণ, সম্পদ, ট্রিপ, বাইরের শ্রম',
                'UUID সহ — সম্পূর্ণ পুনরায় আমদানি করা যাবে',
              ].map((t, i) => (
                <p key={i} className="text-[11px] text-blue-700">✓ {t}</p>
              ))}
              <p className="text-[10px] text-blue-500 mt-1 pt-1 border-t border-blue-100">
                ⚠ এই ফাইল সংরক্ষিত রাখুন। /admin/import থেকে যেকোনো সময় পুনরুদ্ধার করা যাবে।
              </p>
            </div>

            {/* Download button */}
            <button
              onClick={handleRestorableBackup}
              disabled={jsonStatus === 'loading'}
              className="w-full bg-blue-800 text-white text-sm font-bold py-3 rounded-xl active:bg-blue-900 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {jsonStatus === 'loading' && (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              {btnLabel(jsonStatus, '📥 পুনরুদ্ধারযোগ্য ব্যাকআপ ডাউনলোড', 'সংগ্রহ হচ্ছে…')}
            </button>

            {/* Import link */}
            <button
              onClick={() => navigate('/admin/import')}
              className="w-full border border-blue-300 text-blue-700 text-sm font-semibold py-2.5 rounded-xl active:bg-blue-50 flex items-center justify-center gap-2"
            >
              <span>📤</span>
              <span>ব্যাকআপ থেকে পুনরুদ্ধার করুন</span>
            </button>

            {/* Progress log */}
            {jsonLog.length > 0 && (
              <div className="bg-gray-900 rounded-xl p-3 max-h-32 overflow-y-auto">
                {jsonLog.map((line, i) => (
                  <p key={i} className="text-[10px] text-blue-300 font-mono leading-relaxed">{line}</p>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── Advanced: Individual table exports (collapsed) ────────────── */}
        <div className="rounded-2xl border border-gray-200 overflow-hidden">
          <button
            onClick={() => setShowAdvanced(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 active:bg-gray-100"
          >
            <div className="flex items-center gap-2">
              <span className="text-lg">🔧</span>
              <div className="text-left">
                <p className="text-sm font-bold text-gray-700">উন্নত — একক টেবিল এক্সপোর্ট</p>
                <p className="text-xs text-gray-400">প্রতিটি টেবিল আলাদাভাবে Excel বা CSV হিসেবে নামান</p>
              </div>
            </div>
            <svg
              className={`w-5 h-5 text-gray-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
              fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {showAdvanced && (
            <div className="divide-y divide-gray-100">
              {RAW_TABLES.map(def => {
                const exSt = (rowStatus[def.key + 'excel'] ?? 'idle') as Status
                const csvSt = (rowStatus[def.key + 'csv']  ?? 'idle') as Status
                return (
                  <div key={def.key} className="flex items-center gap-3 px-4 py-2.5 bg-white">
                    <p className="flex-1 text-sm text-gray-700 font-medium truncate">{def.label}</p>
                    <div className="flex gap-2 flex-shrink-0">
                      <button
                        onClick={() => handleRowExport(def, 'excel')}
                        disabled={exSt === 'loading'}
                        className={`text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1 ${
                          exSt === 'done'    ? 'border-green-400 bg-green-50 text-green-700'
                          : exSt === 'error' ? 'border-red-300 text-red-600'
                          : 'border-green-300 text-green-700 active:bg-green-50'
                        } disabled:opacity-50`}
                      >
                        {exSt === 'loading' ? <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" /> : null}
                        {exSt === 'done' ? '✓' : '📊 XLS'}
                      </button>
                      <button
                        onClick={() => handleRowExport(def, 'csv')}
                        disabled={csvSt === 'loading'}
                        className={`text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1 ${
                          csvSt === 'done'    ? 'border-green-400 bg-green-50 text-green-700'
                          : csvSt === 'error' ? 'border-red-300 text-red-600'
                          : 'border-gray-300 text-gray-600 active:bg-gray-50'
                        } disabled:opacity-50`}
                      >
                        {csvSt === 'loading' ? <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" /> : null}
                        {csvSt === 'done' ? '✓' : '📄 CSV'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* ── Info note ─────────────────────────────────────────────────── */}
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 space-y-1">
          <p className="text-xs font-bold text-amber-800">ℹ নির্দেশিকা</p>
          <p className="text-xs text-amber-700">• ব্যাকআপ ১ (Excel) — অফলাইনে দেখার ও বোঝার জন্য।</p>
          <p className="text-xs text-amber-700">• ব্যাকআপ ২ (JSON) — সিস্টেম পুনরায় চালু করার জন্য।</p>
          <p className="text-xs text-amber-700">• ছবি/ফাইল: Supabase Storage থেকে আলাদা নামান।</p>
          <p className="text-xs text-amber-700">• ডাটাবেজ-স্তরের ব্যাকআপ: Supabase Dashboard → Database Backups।</p>
        </div>

      </div>
    </MobileLayout>
  )
}
