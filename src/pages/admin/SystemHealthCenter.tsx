/**
 * SystemHealthCenter — সিস্টেম স্বাস্থ্য ও সমস্যা পর্যবেক্ষণ কেন্দ্র
 *
 * Super Admin only. Provides:
 *  - System overview with real-time status
 *  - Multi-layer diagnostic runner (network → hosting → Supabase → app)
 *  - Incident history from server + local event buffer
 *  - Startup flight recorder viewer
 *  - PWA / service worker health
 *  - Offline database health
 *  - Error source classification with Bengali explanations
 *  - Developer report export
 *  - One-click full diagnostic
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import {
  classifyError,
  classifyConnectivityFailure,
  getLocalDiagnosticSummary,
  getLastFlight,
  uploadPendingEvents,
  captureEvent,
  type Severity,
} from '../../lib/diagnostics'

// ── Types ─────────────────────────────────────────────────────────────────────

type CheckStatus = 'pass' | 'fail' | 'warn' | 'timeout' | 'running' | 'skipped' | 'unknown'

interface CheckResult {
  name:        string
  nameBn:      string
  layer:       string
  status:      CheckStatus
  durationMs?: number
  httpStatus?: number
  errorCode?:  string
  detail?:     string
  detailBn?:   string
}

interface SystemEvent {
  id:              string
  event_type:      string
  source_category: string
  severity:        Severity
  fingerprint?:    string
  error_code?:     string
  error_message?:  string
  app_module?:     string
  startup_stage?:  string
  network_status?:  string
  app_version?:    string
  occurred_at:     string
  recovery_outcome?: string
  browser_family?: string
  os_family?:      string
  install_id?:     string
}

interface Incident {
  id:              string
  fingerprint:     string
  title:           string
  title_bn?:       string
  source_category: string
  severity:        Severity
  status:          string
  confirmed_cause?: string
  description_bn?: string
  first_occurred_at: string
  last_occurred_at:  string
  occurrence_count:  number
  recommended_steps?: unknown
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const SEVERITY_COLORS: Record<Severity | string, string> = {
  critical: 'bg-red-100 text-red-800 border-red-200',
  high:     'bg-orange-100 text-orange-800 border-orange-200',
  medium:   'bg-yellow-100 text-yellow-800 border-yellow-200',
  low:      'bg-blue-100 text-blue-800 border-blue-200',
  info:     'bg-gray-100 text-gray-700 border-gray-200',
}

const SEVERITY_LABEL_BN: Record<string, string> = {
  critical: 'সংকটজনক', high: 'উচ্চ', medium: 'মধ্যম', low: 'নিম্ন', info: 'তথ্য',
}

const STATUS_ICON: Record<CheckStatus | string, string> = {
  pass:    '✅', fail: '❌', warn: '⚠️', timeout: '⏱️',
  running: '⏳', skipped: '⏭️', unknown: '❓',
}

const SOURCE_LABEL_BN: Record<string, string> = {
  internet: 'ইন্টারনেট', hosting: 'হোস্টিং', supabase: 'Supabase',
  auth: 'Authentication', database: 'Database', rls: 'RLS/অনুমতি',
  app_code: 'অ্যাপ কোড', pwa: 'PWA/SW', indexeddb: 'IndexedDB',
  offline: 'অফলাইন', device: 'ডিভাইস', unknown: 'অজানা',
}

function statusDot(ok: boolean | null) {
  if (ok === null) return <span className="inline-block w-2.5 h-2.5 rounded-full bg-gray-300" />
  return ok
    ? <span className="inline-block w-2.5 h-2.5 rounded-full bg-green-500" />
    : <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500" />
}

function fmt(ms: number | undefined) {
  if (ms === undefined) return '—'
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'এইমাত্র'
  if (mins < 60) return `${mins} মিনিট আগে`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs} ঘণ্টা আগে`
  return `${Math.floor(hrs / 24)} দিন আগে`
}

// ── Diagnostic Runners ────────────────────────────────────────────────────────

const HOSTING_URL = window.location.origin + '/'
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const TIMEOUT_MS = 8000

async function runCheck(
  name: string, nameBn: string, layer: string,
  fn: () => Promise<{ ok: boolean; httpStatus?: number; detail?: string; detailBn?: string; errorCode?: string }>
): Promise<CheckResult> {
  const start = performance.now()
  try {
    const ctrl = new AbortController()
    const tid = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    let result: { ok: boolean; httpStatus?: number; detail?: string; detailBn?: string; errorCode?: string }
    try {
      result = await fn()
    } finally {
      clearTimeout(tid)
    }
    const durationMs = Math.round(performance.now() - start)
    return {
      name, nameBn, layer,
      status:    result.ok ? (durationMs > 3000 ? 'warn' : 'pass') : 'fail',
      durationMs,
      httpStatus: result.httpStatus,
      errorCode:  result.errorCode,
      detail:     result.detail,
      detailBn:   result.detailBn,
    }
  } catch (err) {
    const durationMs = Math.round(performance.now() - start)
    const isTimeout = (err as Error)?.name === 'AbortError'
    return {
      name, nameBn, layer,
      status:    isTimeout ? 'timeout' : 'fail',
      durationMs,
      detail:    isTimeout ? 'Request timed out' : (err as Error)?.message?.slice(0, 100),
      detailBn:  isTimeout ? 'সংযোগ সময়সীমা অতিক্রান্ত' : 'অজানা সমস্যা',
    }
  }
}

async function checkInternet(): Promise<CheckResult> {
  return runCheck('internet_basic', 'ইন্টারনেট (navigator)', 'network', async () => ({
    ok: navigator.onLine,
    detailBn: navigator.onLine ? 'ব্রাউজার অনলাইন রিপোর্ট করছে' : 'ব্রাউজার অফলাইন রিপোর্ট করছে',
  }))
}

async function checkHosting(): Promise<CheckResult> {
  return runCheck('hosting', 'MA Market হোস্টিং', 'hosting', async () => {
    const res = await fetch(HOSTING_URL + 'manifest.json', { method: 'HEAD', cache: 'no-store' })
    return {
      ok: res.ok,
      httpStatus: res.status,
      detailBn: res.ok ? 'হোস্টিং স্বাভাবিক' : `HTTP ${res.status}`,
    }
  })
}

async function checkSupabaseApi(): Promise<CheckResult> {
  return runCheck('supabase_api', 'Supabase API', 'supabase', async () => {
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
    const res = await fetch(`${SUPABASE_URL}/rest/v1/?apikey=${key}`, { method: 'HEAD', cache: 'no-store' })
    const ok = res.status < 500
    return {
      ok,
      httpStatus: res.status,
      detailBn: ok
        ? `Supabase API সাড়া দিচ্ছে (${res.status})`
        : `Supabase API ত্রুটি: HTTP ${res.status}`,
    }
  })
}

async function checkSupabaseAuth(): Promise<CheckResult> {
  return runCheck('supabase_auth', 'Supabase Authentication', 'supabase', async () => {
    const { data, error } = await supabase.auth.getSession()
    return {
      ok: !error,
      errorCode: error?.status?.toString(),
      detailBn: error
        ? `Auth সমস্যা: ${error.message?.slice(0, 60)}`
        : data.session ? 'সেশন বৈধ' : 'কোনো সক্রিয় সেশন নেই',
    }
  })
}

async function checkDatabase(): Promise<CheckResult> {
  return runCheck('database_rpc', 'ডেটাবেস (Diagnostic Ping)', 'supabase', async () => {
    const { data, error } = await supabase.rpc('fn_diagnostic_ping')
    if (error) {
      const cl = classifyError({ message: error.message, code: error.code, status: error.code ? undefined : 500 })
      return { ok: false, errorCode: error.code ?? cl.code, detailBn: cl.descriptionBn }
    }
    const d = data as { db_ok?: boolean; server_time?: string; schema_version?: number }
    return {
      ok: d?.db_ok === true,
      detailBn: `ডেটাবেস স্বাভাবিক। Schema v${d?.schema_version ?? '?'}`,
      detail: `server_time: ${d?.server_time}`,
    }
  })
}

async function checkSupabaseStorage(): Promise<CheckResult> {
  return runCheck('supabase_storage', 'Supabase Storage', 'supabase', async () => {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'GET',
      headers: {
        apikey:        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
        Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token ?? ''}`,
      },
      cache: 'no-store',
    })
    return {
      ok: res.status < 500,
      httpStatus: res.status,
      detailBn: res.status < 500 ? 'Storage সাড়া দিচ্ছে' : `Storage ত্রুটি: HTTP ${res.status}`,
    }
  })
}

async function checkPwa(): Promise<CheckResult> {
  return runCheck('pwa_sw', 'PWA Service Worker', 'pwa', async () => {
    if (!('serviceWorker' in navigator)) {
      return { ok: false, detailBn: 'Service Worker সমর্থিত নয়' }
    }
    const reg = await navigator.serviceWorker.getRegistration()
    return {
      ok: !!reg,
      detailBn: reg
        ? `SW নিবন্ধিত। Scope: ${reg.scope}`
        : 'Service Worker নিবন্ধিত নেই',
    }
  })
}

async function checkOfflineDb(): Promise<CheckResult> {
  return runCheck('offline_db', 'অফলাইন IndexedDB', 'device', async () => {
    try {
      const dbs = await indexedDB.databases()
      const maDb = dbs.find(d => d.name?.includes('ma_market') || d.name?.includes('MAMarket'))
      return {
        ok: !!maDb,
        detailBn: maDb
          ? `IndexedDB "${maDb.name}" v${maDb.version ?? '?'} পাওয়া গেছে`
          : 'অফলাইন ডেটাবেস পাওয়া যায়নি',
      }
    } catch {
      return { ok: false, detailBn: 'IndexedDB পরীক্ষা করা সম্ভব হয়নি' }
    }
  })
}

async function checkCacheStorage(): Promise<CheckResult> {
  return runCheck('cache_storage', 'ক্যাশ সংগ্রহ', 'pwa', async () => {
    if (!('caches' in window)) {
      return { ok: false, detailBn: 'Cache API সমর্থিত নয়' }
    }
    const names = await caches.keys()
    return {
      ok: names.length > 0,
      detailBn: names.length > 0
        ? `${names.length}টি ক্যাশ পাওয়া গেছে`
        : 'কোনো ক্যাশ নেই — অফলাইন মোড উপলব্ধ নয়',
    }
  })
}

// ── Full Diagnostic Runner ────────────────────────────────────────────────────

type DiagCheckFn = () => Promise<CheckResult>

const ALL_CHECKS: { fn: DiagCheckFn; id: string }[] = [
  { id: 'internet',       fn: checkInternet },
  { id: 'hosting',        fn: checkHosting },
  { id: 'supabase_api',   fn: checkSupabaseApi },
  { id: 'supabase_auth',  fn: checkSupabaseAuth },
  { id: 'database',       fn: checkDatabase },
  { id: 'storage',        fn: checkSupabaseStorage },
  { id: 'pwa',            fn: checkPwa },
  { id: 'cache',          fn: checkCacheStorage },
  { id: 'offline_db',     fn: checkOfflineDb },
]

// ── Component ─────────────────────────────────────────────────────────────────

export default function SystemHealthCenter() {
  const navigate = useNavigate()

  // Tabs
  const [tab, setTab] = useState<'overview' | 'diagnostics' | 'incidents' | 'events' | 'startup' | 'export'>('overview')

  // Diagnostics state
  const [checks, setChecks]           = useState<CheckResult[]>([])
  const [runningDiag, setRunningDiag] = useState(false)
  const [diagRunId, setDiagRunId]     = useState<string | null>(null)
  const [diagSaved, setDiagSaved]     = useState(false)

  // Server data
  const [incidents, setIncidents]   = useState<Incident[]>([])
  const [events, setEvents]         = useState<SystemEvent[]>([])
  const [loadingData, setLoadingData] = useState(true)
  const [uploadResult, setUploadResult] = useState<string | null>(null)

  // Local summary
  const localSummary = getLocalDiagnosticSummary()
  const lastFlight   = getLastFlight()

  // Misc
  const [copied, setCopied] = useState(false)
  const [expandedIncident, setExpandedIncident] = useState<string | null>(null)

  // ── Load server data ────────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    setLoadingData(true)
    const [incRes, evtRes] = await Promise.allSettled([
      supabase.from('system_incidents').select('*').order('last_occurred_at', { ascending: false }).limit(50),
      supabase.from('system_events').select('*').order('occurred_at', { ascending: false }).limit(100),
    ])
    if (incRes.status === 'fulfilled') setIncidents((incRes.value.data ?? []) as Incident[])
    if (evtRes.status === 'fulfilled') setEvents((evtRes.value.data ?? []) as SystemEvent[])
    setLoadingData(false)
  }, [])

  useEffect(() => { loadData() }, [loadData])

  // ── Run full diagnostics ────────────────────────────────────────────────────
  async function runFullDiagnostics() {
    setRunningDiag(true)
    setChecks([])
    setDiagSaved(false)
    const runId = crypto.randomUUID()
    setDiagRunId(runId)

    const results: CheckResult[] = []

    for (const { fn } of ALL_CHECKS) {
      setChecks([...results, { name: '', nameBn: 'পরীক্ষা করা হচ্ছে…', layer: '', status: 'running' }])
      const result = await fn()
      results.push(result)
      setChecks([...results])
    }

    setRunningDiag(false)

    // Persist results to Supabase
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.user?.id) {
        const rows = results.map(r => ({
          run_id:       runId,
          layer:        r.layer,
          check_name:   r.name,
          check_name_bn: r.nameBn,
          status:       r.status,
          duration_ms:  r.durationMs,
          http_status:  r.httpStatus,
          error_code:   r.errorCode,
          error_message: r.detail,
          checked_by:   session.user.id,
          extra:        { detailBn: r.detailBn },
        }))
        await supabase.from('sys_health_checks').insert(rows)
        setDiagSaved(true)
      }
    } catch { /* ignore save failure */ }

    // Record connectivity event
    const snap = {
      internetOk:  results.find(r => r.name === 'internet_basic')?.status === 'pass',
      hostingOk:   results.find(r => r.name === 'hosting')?.status === 'pass',
      supabaseOk:  results.find(r => r.name === 'supabase_api')?.status === 'pass',
      authOk:      results.find(r => r.name === 'supabase_auth')?.status === 'pass',
    }
    const classification = classifyConnectivityFailure(snap)
    const hasFailure = results.some(r => r.status === 'fail' || r.status === 'timeout')
    if (hasFailure) {
      captureEvent({
        event_type:      'info',
        source_category: classification.category,
        severity:        'info',
        app_module:      'system_health_center',
        extra_context:   { run_id: runId, results: results.map(r => ({ name: r.name, status: r.status })) },
      })
    }
  }

  // ── Upload pending events ───────────────────────────────────────────────────
  async function handleUpload() {
    setUploadResult('আপলোড করা হচ্ছে…')
    const { uploaded, failed } = await uploadPendingEvents()
    setUploadResult(`${uploaded} টি আপলোড সফল, ${failed} টি ব্যর্থ।`)
    await loadData()
  }

  // ── Incident status update ──────────────────────────────────────────────────
  async function updateIncidentStatus(id: string, status: string) {
    await supabase.from('system_incidents').update({ status, updated_at: new Date().toISOString() }).eq('id', id)
    await loadData()
  }

  // ── Developer report export ─────────────────────────────────────────────────
  async function copyDevReport() {
    const report = {
      app: 'MA Market',
      generated_at: new Date().toISOString(),
      local_summary: localSummary,
      last_startup_flight: lastFlight,
      recent_checks: checks.map(c => ({
        name: c.name, status: c.status, durationMs: c.durationMs,
        httpStatus: c.httpStatus, errorCode: c.errorCode,
      })),
      open_incidents: incidents.filter(i => !['resolved','expected'].includes(i.status)).slice(0, 10).map(i => ({
        fingerprint: i.fingerprint, severity: i.severity, status: i.status,
        source: i.source_category, occurrences: i.occurrence_count,
        last: i.last_occurred_at,
      })),
      recent_events: events.slice(0, 20).map(e => ({
        type: e.event_type, severity: e.severity, source: e.source_category,
        module: e.app_module, code: e.error_code, occurred: e.occurred_at,
      })),
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }

  // ── Derived stats ───────────────────────────────────────────────────────────
  const openIncidents = incidents.filter(i => !['resolved','expected'].includes(i.status))
  const criticalCount = openIncidents.filter(i => i.severity === 'critical').length
  const highCount     = openIncidents.filter(i => i.severity === 'high').length
  const today = new Date(); today.setHours(0,0,0,0)
  const eventsToday   = events.filter(e => new Date(e.occurred_at) >= today).length

  const overallStatus = criticalCount > 0 ? 'critical'
    : highCount > 0 ? 'degraded'
    : openIncidents.length > 0 ? 'warning'
    : 'healthy'

  const statusColors: Record<string, string> = {
    healthy:  'bg-green-100 text-green-800 border-green-200',
    warning:  'bg-yellow-100 text-yellow-800 border-yellow-200',
    degraded: 'bg-orange-100 text-orange-800 border-orange-200',
    critical: 'bg-red-100 text-red-800 border-red-200',
  }
  const statusLabelBn: Record<string, string> = {
    healthy: 'স্বাভাবিক', warning: 'সতর্কতা', degraded: 'অবনমিত', critical: 'সংকটজনক',
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50">

      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-20">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-gray-500 text-lg p-1">←</button>
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-gray-900 text-sm">সিস্টেম স্বাস্থ্য কেন্দ্র</h1>
            <p className="text-xs text-gray-400">System Health &amp; Error Monitoring</p>
          </div>
          <span className={`px-2 py-1 rounded-full text-xs font-bold border ${statusColors[overallStatus]}`}>
            {statusLabelBn[overallStatus]}
          </span>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 overflow-x-auto pb-1 no-scrollbar">
          {([
            { k: 'overview',     l: 'সারসংক্ষেপ' },
            { k: 'diagnostics',  l: 'ডায়াগনস্টিক' },
            { k: 'incidents',    l: `ঘটনা (${openIncidents.length})` },
            { k: 'events',       l: `লগ (${events.length})` },
            { k: 'startup',      l: 'Startup' },
            { k: 'export',       l: 'এক্সপোর্ট' },
          ] as { k: typeof tab; l: string }[]).map(({ k, l }) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
                tab === k ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 space-y-4 max-w-2xl mx-auto">

        {/* ══ OVERVIEW TAB ══════════════════════════════════════════════════ */}
        {tab === 'overview' && (
          <>
            {/* Quick stats */}
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'সক্রিয় ঘটনা',     value: openIncidents.length,  color: openIncidents.length > 0 ? 'text-orange-600' : 'text-green-600' },
                { label: 'সংকটজনক ঘটনা',    value: criticalCount,          color: criticalCount > 0 ? 'text-red-600' : 'text-green-600' },
                { label: 'আজকের ইভেন্ট',    value: eventsToday,            color: 'text-blue-600' },
                { label: 'স্থানীয় বাফার',   value: localSummary.pending,   color: localSummary.pending > 0 ? 'text-yellow-600' : 'text-green-600' },
              ].map(({ label, value, color }) => (
                <div key={label} className="bg-white rounded-xl p-4 border border-gray-100">
                  <div className={`text-2xl font-bold ${color}`}>{value}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{label}</div>
                </div>
              ))}
            </div>

            {/* Local buffer status */}
            <div className="bg-white rounded-xl border border-gray-100 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-800 text-sm">স্থানীয় ইভেন্ট বাফার</h3>
                <span className="text-xs text-gray-400">{localSummary.total} টি রেকর্ড</span>
              </div>
              <div className="grid grid-cols-5 gap-1.5 mb-3">
                {(['critical','high','medium','low','info'] as Severity[]).map(s => (
                  <div key={s} className={`text-center p-2 rounded-lg border text-xs ${SEVERITY_COLORS[s]}`}>
                    <div className="font-bold">{localSummary.bySeverity[s] ?? 0}</div>
                    <div className="text-xs opacity-75">{SEVERITY_LABEL_BN[s]}</div>
                  </div>
                ))}
              </div>
              {localSummary.pending > 0 && (
                <button
                  onClick={handleUpload}
                  className="w-full bg-green-600 text-white py-2 rounded-lg text-sm font-medium"
                >
                  {localSummary.pending} টি ইভেন্ট আপলোড করুন
                </button>
              )}
              {uploadResult && (
                <p className="text-xs text-gray-500 text-center mt-2">{uploadResult}</p>
              )}
            </div>

            {/* Open incidents summary */}
            {openIncidents.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-100 p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3">সক্রিয় সমস্যাসমূহ</h3>
                <div className="space-y-2">
                  {openIncidents.slice(0, 5).map(i => (
                    <div key={i.id}
                      className={`flex items-start gap-2 p-2 rounded-lg border ${SEVERITY_COLORS[i.severity]}`}
                    >
                      <span className="text-xs font-bold mt-0.5">{SEVERITY_LABEL_BN[i.severity]}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate">{i.title_bn ?? i.title}</p>
                        <p className="text-xs opacity-75">{SOURCE_LABEL_BN[i.source_category] ?? i.source_category} · {timeAgo(i.last_occurred_at)}</p>
                      </div>
                      <span className="text-xs opacity-60">×{i.occurrence_count}</span>
                    </div>
                  ))}
                </div>
                {openIncidents.length > 5 && (
                  <button onClick={() => setTab('incidents')} className="text-xs text-green-600 mt-2 underline">
                    আরও {openIncidents.length - 5} টি ঘটনা দেখুন →
                  </button>
                )}
              </div>
            )}

            {/* Supabase links */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <h3 className="font-semibold text-blue-800 text-sm mb-2">Supabase পর্যবেক্ষণ</h3>
              <p className="text-xs text-blue-600 mb-3">
                CPU, Memory, Connection count, Database logs — এই তথ্যগুলো শুধু Supabase Dashboard থেকে পাওয়া যাবে।
              </p>
              <div className="space-y-1">
                <a href="https://status.supabase.com" target="_blank" rel="noreferrer"
                   className="block text-xs text-blue-700 underline">🔗 Supabase Status Page</a>
                <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer"
                   className="block text-xs text-blue-700 underline">🔗 Supabase Dashboard</a>
              </div>
            </div>
          </>
        )}

        {/* ══ DIAGNOSTICS TAB ═══════════════════════════════════════════════ */}
        {tab === 'diagnostics' && (
          <>
            <button
              onClick={runFullDiagnostics}
              disabled={runningDiag}
              className="w-full bg-green-600 text-white py-3.5 rounded-xl font-bold text-sm active:bg-green-700 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {runningDiag
                ? <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />পরীক্ষা চলছে…</>
                : '🔍 সম্পূর্ণ সিস্টেম পরীক্ষা করুন'}
            </button>

            {diagSaved && (
              <p className="text-xs text-green-600 text-center">✓ ফলাফল সার্ভারে সংরক্ষিত হয়েছে (Run ID: {diagRunId?.slice(0,8)}…)</p>
            )}

            {checks.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                {checks.map((c, i) => (
                  <div key={i} className={`flex items-center gap-3 p-3 ${i > 0 ? 'border-t border-gray-50' : ''}`}>
                    <span className="text-lg w-6 text-center">{STATUS_ICON[c.status]}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800">{c.nameBn || c.name}</p>
                      <p className="text-xs text-gray-500 truncate">{c.detailBn ?? c.detail ?? '—'}</p>
                    </div>
                    <div className="text-right text-xs text-gray-400 shrink-0">
                      <div className="font-mono">{fmt(c.durationMs)}</div>
                      {c.httpStatus && <div>HTTP {c.httpStatus}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Error source analysis after run */}
            {!runningDiag && checks.length > 0 && (() => {
              const snap = {
                internetOk:  checks.find(c => c.name === 'internet_basic')?.status === 'pass',
                hostingOk:   checks.find(c => c.name === 'hosting')?.status === 'pass',
                supabaseOk:  checks.find(c => c.name === 'supabase_api')?.status === 'pass',
                authOk:      checks.find(c => c.name === 'supabase_auth')?.status === 'pass',
              }
              const cl = classifyConnectivityFailure(snap)
              const hasIssue = checks.some(c => ['fail','timeout','warn'].includes(c.status))
              if (!hasIssue) return (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
                  <div className="text-2xl mb-1">✅</div>
                  <p className="text-green-800 font-medium text-sm">সব পরীক্ষা সফল। সিস্টেম স্বাভাবিক।</p>
                </div>
              )
              return (
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xl">🔎</span>
                    <h3 className="font-semibold text-orange-800 text-sm">সমস্যার সম্ভাব্য উৎস বিশ্লেষণ</h3>
                  </div>
                  <p className="text-orange-700 text-sm mb-2">{cl.descriptionBn}</p>
                  <div className="flex gap-2 flex-wrap">
                    <span className={`px-2 py-1 rounded-full text-xs border ${SEVERITY_COLORS.medium}`}>
                      উৎস: {SOURCE_LABEL_BN[cl.category] ?? cl.category}
                    </span>
                    <span className={`px-2 py-1 rounded-full text-xs border ${SEVERITY_COLORS.low}`}>
                      নিশ্চয়তা: {cl.confidence === 'confirmed' ? 'নিশ্চিত' : cl.confidence === 'probable' ? 'সম্ভাব্য' : 'অনুমানিত'}
                    </span>
                  </div>
                </div>
              )
            })()}
          </>
        )}

        {/* ══ INCIDENTS TAB ═════════════════════════════════════════════════ */}
        {tab === 'incidents' && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-700 text-sm">{openIncidents.length} টি সক্রিয় ঘটনা</h2>
              <button onClick={loadData} className="text-xs text-green-600 underline">
                {loadingData ? '…' : 'রিফ্রেশ'}
              </button>
            </div>

            {incidents.length === 0 && !loadingData && (
              <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center">
                <p className="text-green-700 text-sm">কোনো ঘটনা রেকর্ড নেই।</p>
              </div>
            )}

            {incidents.map(inc => (
              <div key={inc.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                <button
                  className="w-full text-left p-4"
                  onClick={() => setExpandedIncident(e => e === inc.id ? null : inc.id)}
                >
                  <div className="flex items-start gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold border shrink-0 ${SEVERITY_COLORS[inc.severity]}`}>
                      {SEVERITY_LABEL_BN[inc.severity]}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 leading-tight">
                        {inc.title_bn ?? inc.title}
                      </p>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                        <span className="text-xs text-gray-400">{SOURCE_LABEL_BN[inc.source_category] ?? inc.source_category}</span>
                        <span className="text-xs text-gray-400">×{inc.occurrence_count}</span>
                        <span className="text-xs text-gray-400">{timeAgo(inc.last_occurred_at)}</span>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-xs border shrink-0 ${
                      inc.status === 'resolved' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-600 border-gray-200'
                    }`}>
                      {inc.status}
                    </span>
                  </div>
                </button>

                {expandedIncident === inc.id && (
                  <div className="border-t border-gray-100 p-4 space-y-3">
                    {inc.description_bn && (
                      <p className="text-sm text-gray-600">{inc.description_bn}</p>
                    )}
                    <div className="text-xs text-gray-500 space-y-1">
                      <div>প্রথম: {new Date(inc.first_occurred_at).toLocaleString('bn-BD')}</div>
                      <div>সর্বশেষ: {new Date(inc.last_occurred_at).toLocaleString('bn-BD')}</div>
                      {inc.confirmed_cause && <div>নিশ্চিত কারণ: {inc.confirmed_cause}</div>}
                      {inc.fingerprint && (
                        <div className="font-mono text-xs text-gray-400 break-all">{inc.fingerprint}</div>
                      )}
                    </div>

                    {/* Status actions */}
                    <div className="flex gap-1.5 flex-wrap">
                      {['acknowledged','investigating','resolved'].map(s => (
                        <button
                          key={s}
                          onClick={() => updateIncidentStatus(inc.id, s)}
                          disabled={inc.status === s}
                          className={`px-2 py-1 rounded-lg text-xs border transition-all ${
                            inc.status === s
                              ? 'bg-green-600 text-white border-green-600'
                              : 'bg-white text-gray-600 border-gray-200'
                          }`}
                        >
                          {s === 'acknowledged' ? 'স্বীকৃত' : s === 'investigating' ? 'তদন্তাধীন' : 'সমাধান'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {/* ══ EVENTS TAB ════════════════════════════════════════════════════ */}
        {tab === 'events' && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-700 text-sm">সার্ভার ইভেন্ট লগ ({events.length})</h2>
              <button onClick={loadData} className="text-xs text-green-600 underline">রিফ্রেশ</button>
            </div>

            {events.length === 0 && !loadingData && (
              <div className="bg-gray-50 rounded-xl p-6 text-center">
                <p className="text-gray-500 text-sm">কোনো সার্ভার ইভেন্ট নেই।</p>
                <p className="text-xs text-gray-400 mt-1">স্থানীয় বাফার থেকে আপলোড করুন।</p>
              </div>
            )}

            {events.map(evt => (
              <div key={evt.id} className={`bg-white rounded-xl border p-3 ${
                evt.severity === 'critical' ? 'border-red-200' :
                evt.severity === 'high' ? 'border-orange-200' : 'border-gray-100'
              }`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className={`px-1.5 py-0.5 rounded text-xs border font-medium ${SEVERITY_COLORS[evt.severity]}`}>
                    {SEVERITY_LABEL_BN[evt.severity]}
                  </span>
                  <span className="text-xs text-gray-500">{SOURCE_LABEL_BN[evt.source_category] ?? evt.source_category}</span>
                  <span className="text-xs text-gray-400 ml-auto">{timeAgo(evt.occurred_at)}</span>
                </div>
                <p className="text-xs text-gray-700">
                  <span className="font-medium">{evt.event_type}</span>
                  {evt.app_module && ` · ${evt.app_module}`}
                  {evt.error_code && ` · ${evt.error_code}`}
                </p>
                {evt.error_message && (
                  <p className="text-xs text-gray-500 mt-0.5 truncate">{evt.error_message}</p>
                )}
              </div>
            ))}

            {/* Local events */}
            {localSummary.recentErrors.length > 0 && (
              <>
                <div className="border-t border-gray-200 pt-3">
                  <h3 className="text-xs font-medium text-gray-500 mb-2">স্থানীয় বাফার (আপলোড বাকি: {localSummary.pending})</h3>
                  {localSummary.recentErrors.map((e, i) => (
                    <div key={i} className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-xs px-1 rounded ${SEVERITY_COLORS[e.severity]}`}>{SEVERITY_LABEL_BN[e.severity]}</span>
                        <span className="text-xs text-gray-600">{e.event_type}</span>
                        <span className="text-xs text-gray-400 ml-auto">{timeAgo(e.occurred_at)}</span>
                      </div>
                      {e.error_message && <p className="text-xs text-gray-500 mt-0.5 truncate">{e.error_message}</p>}
                    </div>
                  ))}
                  <button
                    onClick={handleUpload}
                    className="w-full bg-yellow-500 text-white py-2 rounded-lg text-sm mt-2"
                  >
                    স্থানীয় ইভেন্ট আপলোড করুন
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* ══ STARTUP TAB ═══════════════════════════════════════════════════ */}
        {tab === 'startup' && (
          <>
            <h2 className="font-semibold text-gray-700 text-sm">Startup Flight Recorder</h2>

            {!lastFlight ? (
              <div className="bg-gray-50 rounded-xl p-6 text-center">
                <p className="text-gray-500 text-sm">কোনো Startup রেকর্ড নেই।</p>
              </div>
            ) : (() => {
              const f = lastFlight as {
                stages?: Array<{ stage: string; success?: boolean; duration_ms?: number; error_code?: string }>
                total_ms?: number
                usable?: boolean
                timestamp?: string
                version?: string
              }
              return (
                <>
                  <div className={`rounded-xl p-4 border ${f.usable ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{f.usable ? '✅' : '❌'}</span>
                      <div>
                        <p className={`font-semibold text-sm ${f.usable ? 'text-green-800' : 'text-red-800'}`}>
                          {f.usable ? 'অ্যাপ সফলভাবে চালু হয়েছে' : 'অ্যাপ চালু হতে সমস্যা হয়েছে'}
                        </p>
                        <p className="text-xs text-gray-500">
                          মোট: {fmt(f.total_ms)} · v{f.version} · {f.timestamp ? timeAgo(f.timestamp) : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  {(f.stages ?? []).length > 0 && (
                    <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                      {(f.stages ?? []).map((s, i) => (
                        <div key={i} className={`flex items-center gap-3 p-3 ${i > 0 ? 'border-t border-gray-50' : ''}`}>
                          <span className="text-sm">{s.success === false ? '❌' : s.success === true ? '✅' : '⏳'}</span>
                          <div className="flex-1">
                            <p className="text-xs font-medium text-gray-700">{s.stage}</p>
                            {s.error_code && <p className="text-xs text-red-500">{s.error_code}</p>}
                          </div>
                          <span className="text-xs text-gray-400 font-mono">{fmt(s.duration_ms)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )
            })()}

            {/* PWA + SW health inline */}
            <div className="bg-white rounded-xl border border-gray-100 p-4">
              <h3 className="font-semibold text-gray-800 text-sm mb-3">PWA স্বাস্থ্য</h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span>Service Worker সমর্থন</span>
                  {statusDot('serviceWorker' in navigator)}
                </div>
                <div className="flex justify-between">
                  <span>PWA মোড</span>
                  {statusDot(window.matchMedia('(display-mode: standalone)').matches)}
                </div>
                <div className="flex justify-between">
                  <span>Cache API</span>
                  {statusDot('caches' in window)}
                </div>
                <div className="flex justify-between">
                  <span>IndexedDB</span>
                  {statusDot('indexedDB' in window)}
                </div>
                <div className="flex justify-between">
                  <span>Persistent Storage</span>
                  {statusDot(null)}
                </div>
              </div>
              <button
                onClick={async () => {
                  if (navigator.storage?.persist) {
                    const granted = await navigator.storage.persist()
                    alert(granted ? 'Persistent Storage মঞ্জুর হয়েছে ✅' : 'Persistent Storage পাওয়া যায়নি')
                  }
                }}
                className="mt-3 w-full text-xs text-green-600 border border-green-200 rounded-lg py-2"
              >
                Persistent Storage অনুরোধ করুন
              </button>
            </div>
          </>
        )}

        {/* ══ EXPORT TAB ════════════════════════════════════════════════════ */}
        {tab === 'export' && (
          <>
            <h2 className="font-semibold text-gray-700 text-sm">Developer Report এক্সপোর্ট</h2>

            <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
              <p className="text-sm text-gray-600">
                VS Code Agent বা Developer-এর জন্য সম্পূর্ণ ডায়াগনস্টিক রিপোর্ট তৈরি করুন।
              </p>
              <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-500 space-y-1">
                <p>✓ অ্যাপ সংস্করণ ও পরিবেশ</p>
                <p>✓ সর্বশেষ Startup রেকর্ড</p>
                <p>✓ সক্রিয় ঘটনার সারসংক্ষেপ</p>
                <p>✓ সর্বশেষ ডায়াগনস্টিক ফলাফল</p>
                <p>✓ সাম্প্রতিক ইভেন্ট লগ</p>
                <p>✗ পাসওয়ার্ড, টোকেন, আর্থিক তথ্য — অন্তর্ভুক্ত নয়</p>
              </div>
              <button
                onClick={copyDevReport}
                className="w-full bg-green-600 text-white py-3 rounded-xl font-semibold text-sm"
              >
                {copied ? '✓ কপি হয়েছে!' : 'VS Code Agent-এর জন্য Report কপি করুন'}
              </button>
            </div>

            {/* Event purge */}
            <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
              <h3 className="font-semibold text-gray-800 text-sm">পুরনো ইভেন্ট মুছুন</h3>
              <p className="text-xs text-gray-500">30 দিনের বেশি পুরনো routine ইভেন্ট মুছে ফেলুন। আর্থিক রেকর্ড স্পর্শ করা হবে না।</p>
              <button
                onClick={async () => {
                  if (!confirm('30 দিনের পুরনো routine ইভেন্ট মুছে ফেলবেন?')) return
                  const { data, error } = await supabase.rpc('fn_purge_old_diagnostic_events', { days_to_keep: 30 })
                  alert(error ? `ত্রুটি: ${error.message}` : `${data} টি ইভেন্ট মুছে ফেলা হয়েছে।`)
                  loadData()
                }}
                className="w-full bg-red-50 text-red-700 border border-red-200 py-2 rounded-lg text-sm"
              >
                পুরনো ইভেন্ট মুছুন (30+ দিন)
              </button>
            </div>

            {/* Error code reference */}
            <div className="bg-white rounded-xl border border-gray-100 p-4">
              <h3 className="font-semibold text-gray-800 text-sm mb-3">Error Code রেফারেন্স</h3>
              <div className="space-y-1.5 text-xs">
                {[
                  ['HTTP 400', 'অবৈধ অনুরোধ বা ইনপুট'],
                  ['HTTP 401', 'Authentication বা টোকেন সমস্যা'],
                  ['HTTP 403', 'RLS বা অ্যাক্সেস নিষেধ'],
                  ['HTTP 404', 'API endpoint বা রেকর্ড নেই'],
                  ['HTTP 429', 'Rate Limit অতিক্রান্ত'],
                  ['HTTP 500', 'সার্ভার-পার্শ্বীয় ত্রুটি'],
                  ['HTTP 502/503/504', 'হোস্টিং বা গেটওয়ে সমস্যা'],
                  ['PG 42501', 'অপর্যাপ্ত ডেটাবেস অনুমতি (RLS)'],
                  ['PG 23505', 'ডুপ্লিকেট রেকর্ড (Unique Constraint)'],
                  ['PG 23503', 'সংযুক্ত রেকর্ড নেই (Foreign Key)'],
                  ['PG 57014', 'Query বাতিল / টাইমআউট'],
                  ['PG 40P01', 'Deadlock সনাক্ত'],
                  ['PG 53300', 'ডেটাবেস সংযোগ সীমা অতিক্রান্ত'],
                ].map(([code, desc]) => (
                  <div key={code} className="flex gap-2">
                    <span className="font-mono text-gray-400 w-28 shrink-0">{code}</span>
                    <span className="text-gray-600">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

      </div>
    </div>
  )
}
