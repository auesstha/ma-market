/**
 * diagnostics.ts — MA Market System Health Monitoring Engine
 *
 * Responsibilities:
 *  - Capture diagnostic events (startup, auth, API, crash, offline, sync)
 *  - Persist locally (localStorage) when offline or before Supabase available
 *  - Fingerprint and group repeated errors
 *  - Sanitize sensitive data before any persistence or transmission
 *  - Sync pending events to Supabase when online
 *  - Provide startup flight recorder
 *
 * Rules:
 *  - Never stores passwords, tokens, keys, or financial mutation payloads
 *  - Never replays financial operations
 *  - Never modifies business records
 *  - Lightweight — event-based, not continuous polling
 *  - Fails silently — monitoring must never crash the application
 */

import { supabase } from '../supabase'

// ── Types ─────────────────────────────────────────────────────────────────────

export type EventType =
  | 'startup_failure'
  | 'auth_error'
  | 'api_error'
  | 'crash'
  | 'offline_snapshot'
  | 'sync_error'
  | 'pwa_error'
  | 'financial_uncertain'
  | 'duplicate_prevented'
  | 'recovery'
  | 'startup_ok'
  | 'info'

export type SourceCategory =
  | 'internet'
  | 'hosting'
  | 'supabase'
  | 'auth'
  | 'database'
  | 'rls'
  | 'app_code'
  | 'pwa'
  | 'indexeddb'
  | 'offline'
  | 'device'
  | 'unknown'

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export interface DiagnosticEvent {
  event_type: EventType
  source_category: SourceCategory
  severity: Severity
  fingerprint?: string
  error_code?: string
  error_message?: string
  stack_signature?: string
  app_module?: string
  route_template?: string
  startup_stage?: string
  network_status?: string
  duration_ms?: number
  recovery_attempted?: boolean
  recovery_outcome?: string
  operation_id?: string
  extra_context?: Record<string, unknown>
}

export interface StartupStageRecord {
  stage: string
  started_at: number      // performance.now()
  ended_at?: number
  duration_ms?: number
  success?: boolean
  error_code?: string
}

// ── Constants ─────────────────────────────────────────────────────────────────

const LOCAL_EVENTS_KEY  = 'ma_diag_events'
const LOCAL_FLIGHT_KEY  = 'ma_startup_flight'
const INSTALL_ID_KEY    = 'ma_install_id'
const MAX_LOCAL_EVENTS  = 100
const MAX_STACK_FRAMES  = 3
const APP_VERSION       = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? 'unknown'

// ── Install ID ─────────────────────────────────────────────────────────────────

function getInstallId(): string {
  try {
    let id = localStorage.getItem(INSTALL_ID_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(INSTALL_ID_KEY, id)
    }
    return id
  } catch {
    return 'unknown'
  }
}

// ── Sanitization ──────────────────────────────────────────────────────────────

const REDACT_PATTERNS = [
  /eyJ[A-Za-z0-9_-]{20,}/g,                        // JWT
  /Bearer\s+[^\s]+/gi,                              // Bearer token
  /password[=:]\s*\S+/gi,                           // password= or password:
  /apikey[=:]\s*\S+/gi,                             // apikey
  /service_role[=:]\s*\S+/gi,                       // service_role
  /sk-[A-Za-z0-9]{20,}/g,                           // OpenAI-like keys
  /sbp_[A-Za-z0-9]{20,}/g,                          // Supabase personal token
  /sb_[A-Za-z0-9]{30,}/g,                           // Supabase publishable key
]

function sanitize(text: string): string {
  let s = text
  for (const p of REDACT_PATTERNS) {
    s = s.replace(p, '[REDACTED]')
  }
  return s.slice(0, 500)   // hard cap
}

function sanitizeStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined
  const frames = stack
    .split('\n')
    .filter(l => l.trim().startsWith('at '))
    .slice(0, MAX_STACK_FRAMES)
    .map(l => sanitize(l.trim()))
  return frames.join(' | ')
}

function sanitizeContext(ctx: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {}
  const BLOCKED = new Set(['password','token','key','secret','auth','bearer','apikey'])
  for (const [k, v] of Object.entries(ctx)) {
    if (BLOCKED.has(k.toLowerCase())) { safe[k] = '[REDACTED]'; continue }
    if (typeof v === 'string') safe[k] = sanitize(v)
    else if (typeof v === 'number' || typeof v === 'boolean') safe[k] = v
    else safe[k] = '[complex]'
  }
  return safe
}

// ── Fingerprinting ────────────────────────────────────────────────────────────

function makeFingerprint(event: DiagnosticEvent): string {
  const parts = [
    event.source_category,
    event.event_type,
    event.error_code ?? '',
    event.app_module ?? '',
    (event.stack_signature ?? '').split(' | ')[0].slice(0, 60),
  ]
  return parts.join('::')
}

// ── Browser / Device Context ──────────────────────────────────────────────────

function getBrowserFamily(): string {
  const ua = navigator.userAgent
  if (/Firefox/i.test(ua)) return 'Firefox'
  if (/Edg/i.test(ua)) return 'Edge'
  if (/Chrome/i.test(ua)) return 'Chrome'
  if (/Safari/i.test(ua)) return 'Safari'
  return 'Other'
}

function getOsFamily(): string {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'Android'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Mac/i.test(ua)) return 'macOS'
  if (/Linux/i.test(ua)) return 'Linux'
  return 'Other'
}

function isPwa(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
}

// ── Local Buffer ──────────────────────────────────────────────────────────────

interface LocalEventRecord extends DiagnosticEvent {
  client_event_id: string
  occurred_at: string
  install_id: string
  browser_family: string
  os_family: string
  is_pwa: boolean
  app_version: string
  _uploaded: boolean
}

function loadLocalEvents(): LocalEventRecord[] {
  try {
    const s = localStorage.getItem(LOCAL_EVENTS_KEY)
    return s ? (JSON.parse(s) as LocalEventRecord[]) : []
  } catch { return [] }
}

function saveLocalEvents(events: LocalEventRecord[]): void {
  try {
    // Keep newest MAX_LOCAL_EVENTS
    const trimmed = events.slice(-MAX_LOCAL_EVENTS)
    localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(trimmed))
  } catch { /* storage full — silently skip */ }
}

function appendLocalEvent(event: LocalEventRecord): void {
  try {
    const events = loadLocalEvents()
    events.push(event)
    saveLocalEvents(events)
  } catch { /* ignore */ }
}

// ── Core Capture ──────────────────────────────────────────────────────────────

export function captureEvent(event: DiagnosticEvent): void {
  try {
    const sanitized: DiagnosticEvent = {
      ...event,
      error_message:   event.error_message ? sanitize(event.error_message) : undefined,
      stack_signature: sanitizeStack(event.stack_signature),
      extra_context:   event.extra_context ? sanitizeContext(event.extra_context) : undefined,
    }

    const fingerprint = sanitized.fingerprint ?? makeFingerprint(sanitized)

    const record: LocalEventRecord = {
      ...sanitized,
      fingerprint,
      client_event_id: crypto.randomUUID(),
      occurred_at:     new Date().toISOString(),
      install_id:      getInstallId(),
      browser_family:  getBrowserFamily(),
      os_family:       getOsFamily(),
      is_pwa:          isPwa(),
      app_version:     APP_VERSION,
      _uploaded:       false,
    }

    appendLocalEvent(record)

    // Try immediate upload if likely online
    if (navigator.onLine) {
      uploadPendingEvents().catch(() => { /* background */ })
    }
  } catch { /* monitoring must never crash the app */ }
}

export function captureError(
  error: unknown,
  options: {
    module?: string
    route?: string
    stage?: string
    operationId?: string
    extraContext?: Record<string, unknown>
  } = {}
): void {
  try {
    const err = error instanceof Error ? error : new Error(String(error))
    const { code, category, severity } = classifyError(err)

    captureEvent({
      event_type:      code.startsWith('startup') ? 'startup_failure' : 'crash',
      source_category: category,
      severity,
      error_code:      code,
      error_message:   err.message,
      stack_signature: err.stack,
      app_module:      options.module,
      route_template:  options.route,
      startup_stage:   options.stage,
      network_status:  navigator.onLine ? 'online' : 'offline',
      operation_id:    options.operationId,
      extra_context:   options.extraContext,
    })
  } catch { /* ignore */ }
}

// ── Error Classifier ──────────────────────────────────────────────────────────

interface Classification {
  code: string
  category: SourceCategory
  severity: Severity
  descriptionBn: string
}

export function classifyError(error: Error | { message: string; code?: string | number; status?: number }): Classification {
  const msg = (error.message ?? '').toLowerCase()
  const status = (error as { status?: number }).status ?? 0
  const pgCode = (error as { code?: string }).code ?? ''

  // Network / connectivity
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network request failed')) {
    return { code: 'network_fetch_failed', category: 'internet',  severity: 'high',
             descriptionBn: 'ইন্টারনেট সংযোগ বিচ্ছিন্ন বা সার্ভার অনুপলব্ধ।' }
  }
  if (msg.includes('aborted') || msg.includes('abort')) {
    return { code: 'request_aborted', category: 'internet', severity: 'medium',
             descriptionBn: 'সার্ভার অনুরোধ বাতিল হয়েছে (টাইমআউট বা সংযোগ ত্যাগ)।' }
  }

  // HTTP status codes
  if (status === 401 || msg.includes('401') || msg.includes('unauthorized')) {
    return { code: 'http_401', category: 'auth', severity: 'high',
             descriptionBn: 'লগইন মেয়াদ শেষ হয়েছে বা অনুমোদন নেই।' }
  }
  if (status === 403 || msg.includes('403') || msg.includes('forbidden')) {
    return { code: 'http_403', category: 'rls', severity: 'high',
             descriptionBn: 'ডেটাবেস নীতি (RLS) বা অনুমতি সমস্যা।' }
  }
  if (status === 404) {
    return { code: 'http_404', category: 'supabase', severity: 'medium',
             descriptionBn: 'API endpoint বা ডেটা খুঁজে পাওয়া যায়নি।' }
  }
  if (status === 429 || msg.includes('429') || msg.includes('rate limit')) {
    return { code: 'http_429', category: 'supabase', severity: 'medium',
             descriptionBn: 'অনুরোধের হার সীমা অতিক্রান্ত (Rate Limit)।' }
  }
  if (status === 500 || msg.includes('500')) {
    return { code: 'http_500', category: 'supabase', severity: 'high',
             descriptionBn: 'সার্ভার-পার্শ্বীয় ত্রুটি (Internal Server Error)।' }
  }
  if (status === 502 || status === 503 || status === 504) {
    return { code: `http_${status}`, category: 'hosting', severity: 'high',
             descriptionBn: 'হোস্টিং বা গেটওয়ে অনুপলব্ধ।' }
  }

  // PostgreSQL error codes
  if (pgCode === '42501' || msg.includes('42501') || msg.includes('insufficient_privilege')) {
    return { code: 'pg_42501', category: 'rls', severity: 'high',
             descriptionBn: 'ডেটাবেস অনুমতি অপর্যাপ্ত (RLS বা অ্যাক্সেস নীতি সমস্যা)।' }
  }
  if (pgCode === '23505' || msg.includes('unique')) {
    return { code: 'pg_23505', category: 'database', severity: 'medium',
             descriptionBn: 'ডুপ্লিকেট রেকর্ড — একই তথ্য আগে থেকেই বিদ্যমান।' }
  }
  if (pgCode === '23503' || msg.includes('foreign key')) {
    return { code: 'pg_23503', category: 'database', severity: 'medium',
             descriptionBn: 'সংযুক্ত রেকর্ড নেই (Foreign Key সমস্যা)।' }
  }
  if (pgCode === '57014' || msg.includes('canceling') || msg.includes('timeout')) {
    return { code: 'pg_57014', category: 'database', severity: 'medium',
             descriptionBn: 'ডেটাবেস query বাতিল হয়েছে (টাইমআউট)।' }
  }
  if (pgCode === '40P01' || msg.includes('deadlock')) {
    return { code: 'pg_40p01', category: 'database', severity: 'high',
             descriptionBn: 'ডেটাবেস Deadlock সনাক্ত করা হয়েছে।' }
  }
  if (pgCode === '53300' || msg.includes('too many connections')) {
    return { code: 'pg_53300', category: 'supabase', severity: 'critical',
             descriptionBn: 'ডেটাবেস সংযোগ সীমা অতিক্রান্ত।' }
  }

  // Local storage / IndexedDB
  if (msg.includes('indexeddb') || msg.includes('dexie') || msg.includes('idb')) {
    return { code: 'indexeddb_error', category: 'indexeddb', severity: 'medium',
             descriptionBn: 'স্থানীয় IndexedDB ডেটাবেসে সমস্যা।' }
  }
  if (msg.includes('quota') || msg.includes('storage')) {
    return { code: 'storage_quota', category: 'device', severity: 'high',
             descriptionBn: 'ডিভাইসে সংরক্ষণের জায়গা শেষ।' }
  }

  // Dynamic import / chunk loading
  if (msg.includes('dynamically imported') || msg.includes('failed to load') ||
      msg.includes('loading chunk') || msg.includes('loading css chunk')) {
    return { code: 'dynamic_import_failed', category: 'pwa', severity: 'high',
             descriptionBn: 'অ্যাপের একটি অংশ লোড হয়নি (Cache বা নেটওয়ার্ক সমস্যা)।' }
  }

  // Service worker
  if (msg.includes('service worker') || msg.includes('serviceworker')) {
    return { code: 'sw_error', category: 'pwa', severity: 'medium',
             descriptionBn: 'Service Worker সমস্যা।' }
  }

  // Generic JS
  if (msg.includes('cannot read') || msg.includes('is not a function') ||
      msg.includes('is undefined') || msg.includes('is null')) {
    return { code: 'js_runtime', category: 'app_code', severity: 'medium',
             descriptionBn: 'অ্যাপ্লিকেশন কোডে রানটাইম ত্রুটি।' }
  }

  return { code: 'unknown', category: 'unknown', severity: 'medium',
           descriptionBn: 'ত্রুটির উৎস চিহ্নিত করা সম্ভব হয়নি।' }
}

// ── Startup Flight Recorder ───────────────────────────────────────────────────

const flightStages: StartupStageRecord[] = []
let flightStartedAt = 0

export function flightStart(): void {
  try {
    flightStartedAt = performance.now()
    flightStages.length = 0
  } catch { /* ignore */ }
}

export function flightStage(stage: string): (success?: boolean, errorCode?: string) => void {
  const startedAt = performance.now()
  const record: StartupStageRecord = { stage, started_at: startedAt }
  flightStages.push(record)

  return function completeStage(success = true, errorCode?: string) {
    record.ended_at = performance.now()
    record.duration_ms = Math.round(record.ended_at - startedAt)
    record.success = success
    record.error_code = errorCode
    _persistFlight()
  }
}

export function flightComplete(usable: boolean): void {
  try {
    const totalMs = Math.round(performance.now() - flightStartedAt)
    const flight = {
      stages:    flightStages.map(s => ({ ...s })),
      total_ms:  totalMs,
      usable,
      timestamp: new Date().toISOString(),
      version:   APP_VERSION,
    }
    localStorage.setItem(LOCAL_FLIGHT_KEY, JSON.stringify(flight))

    // Capture startup event
    if (!usable) {
      const lastFailed = flightStages.filter(s => s.success === false).pop()
      captureEvent({
        event_type:      'startup_failure',
        source_category: 'unknown',
        severity:        'high',
        startup_stage:   lastFailed?.stage ?? 'unknown',
        duration_ms:     totalMs,
        network_status:  navigator.onLine ? 'online' : 'offline',
        extra_context:   { total_stages: flightStages.length, last_stage: lastFailed?.stage },
      })
    }
  } catch { /* ignore */ }
}

function _persistFlight(): void {
  try {
    const existing = localStorage.getItem(LOCAL_FLIGHT_KEY)
    const prev = existing ? JSON.parse(existing) : {}
    localStorage.setItem(LOCAL_FLIGHT_KEY, JSON.stringify({
      ...prev,
      stages: flightStages.map(s => ({ ...s })),
      updated: new Date().toISOString(),
    }))
  } catch { /* ignore */ }
}

export function getLastFlight(): Record<string, unknown> | null {
  try {
    const s = localStorage.getItem(LOCAL_FLIGHT_KEY)
    return s ? JSON.parse(s) : null
  } catch { return null }
}

// ── Upload Pending Events ─────────────────────────────────────────────────────

let _uploadInProgress = false

export async function uploadPendingEvents(): Promise<{ uploaded: number; failed: number }> {
  if (_uploadInProgress) return { uploaded: 0, failed: 0 }
  _uploadInProgress = true

  let uploaded = 0
  let failed = 0

  try {
    const events = loadLocalEvents()
    const pending = events.filter(e => !e._uploaded)
    if (pending.length === 0) return { uploaded: 0, failed: 0 }

    // Batch upload in groups of 10
    const BATCH = 10
    for (let i = 0; i < pending.length; i += BATCH) {
      const batch = pending.slice(i, i + BATCH)
      const rows = batch.map(e => ({
        event_type:        e.event_type,
        source_category:   e.source_category,
        severity:          e.severity,
        fingerprint:       e.fingerprint,
        error_code:        e.error_code,
        error_message:     e.error_message,
        stack_signature:   e.stack_signature,
        app_module:        e.app_module,
        route_template:    e.route_template,
        startup_stage:     e.startup_stage,
        network_status:    e.network_status,
        app_version:       e.app_version,
        duration_ms:       e.duration_ms,
        recovery_attempted: e.recovery_attempted,
        recovery_outcome:  e.recovery_outcome,
        operation_id:      e.operation_id,
        client_event_id:   e.client_event_id,
        install_id:        e.install_id,
        browser_family:    e.browser_family,
        os_family:         e.os_family,
        is_pwa:            e.is_pwa,
        occurred_at:       e.occurred_at,
        extra_context:     e.extra_context ?? null,
      }))

      const { error } = await supabase.from('system_events').insert(rows)
      if (!error) {
        // Mark as uploaded in local store
        const ids = new Set(batch.map(e => e.client_event_id))
        const updated = loadLocalEvents().map(e =>
          ids.has(e.client_event_id) ? { ...e, _uploaded: true } : e
        )
        saveLocalEvents(updated)
        uploaded += batch.length
      } else {
        failed += batch.length
      }
    }
  } catch {
    failed++
  } finally {
    _uploadInProgress = false
  }

  return { uploaded, failed }
}

// ── API Error Interceptor Helper ──────────────────────────────────────────────

export function captureSupabaseError(
  error: { message?: string; code?: string; status?: number; details?: string },
  module: string,
  route?: string
): void {
  if (!error) return
  try {
    const synthetic = new Error(error.message ?? 'Supabase error')
    ;(synthetic as unknown as Record<string, unknown>).code   = error.code
    ;(synthetic as unknown as Record<string, unknown>).status = error.status
    captureError(synthetic, { module, route })
  } catch { /* ignore */ }
}

// ── Connectivity Comparison Helper ────────────────────────────────────────────

export interface ConnectivitySnapshot {
  internetOk: boolean
  hostingOk:  boolean
  supabaseOk: boolean
  authOk:     boolean
}

export function classifyConnectivityFailure(snap: ConnectivitySnapshot): {
  category: SourceCategory
  descriptionBn: string
  confidence: 'confirmed' | 'probable' | 'possible' | 'unknown'
} {
  if (!snap.internetOk) {
    return { category: 'internet', descriptionBn: 'ইন্টারনেট সংযোগ নেই।', confidence: 'confirmed' }
  }
  if (snap.internetOk && !snap.hostingOk && !snap.supabaseOk) {
    return { category: 'hosting', descriptionBn: 'হোস্টিং এবং Supabase উভয়ই অনুপলব্ধ — নেটওয়ার্ক পাথ সমস্যা সম্ভব।', confidence: 'probable' }
  }
  if (snap.internetOk && snap.hostingOk && !snap.supabaseOk) {
    return { category: 'supabase', descriptionBn: 'ইন্টারনেট ও হোস্টিং ঠিক আছে কিন্তু Supabase সাড়া দিচ্ছে না।', confidence: 'probable' }
  }
  if (snap.internetOk && snap.supabaseOk && !snap.authOk) {
    return { category: 'auth', descriptionBn: 'Supabase পৌঁছানো যাচ্ছে কিন্তু Authentication সাড়া দিচ্ছে না।', confidence: 'probable' }
  }
  if (snap.internetOk && snap.supabaseOk && snap.authOk) {
    return { category: 'app_code', descriptionBn: 'সার্ভার পরিষেবা স্বাভাবিক — সমস্যা অ্যাপ্লিকেশন কোডে থাকতে পারে।', confidence: 'possible' }
  }
  return { category: 'unknown', descriptionBn: 'ত্রুটির উৎস নির্ধারণে পর্যাপ্ত তথ্য নেই।', confidence: 'unknown' }
}

// ── Global Unhandled Error Capture ───────────────────────────────────────────

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (evt) => {
    captureError(evt.error ?? new Error(evt.message), {
      module: 'global',
      route:  window.location.pathname,
      extraContext: { filename: evt.filename, lineno: evt.lineno },
    })
  })

  window.addEventListener('unhandledrejection', (evt) => {
    const reason = evt.reason instanceof Error ? evt.reason : new Error(String(evt.reason))
    captureError(reason, { module: 'global_promise', route: window.location.pathname })
  })
}

// ── Summary for Health Center ─────────────────────────────────────────────────

export function getLocalDiagnosticSummary(): {
  total: number
  pending: number
  byType: Record<string, number>
  bySeverity: Record<string, number>
  recentErrors: LocalEventRecord[]
} {
  try {
    const events = loadLocalEvents()
    const pending = events.filter(e => !e._uploaded).length
    const byType: Record<string, number> = {}
    const bySeverity: Record<string, number> = {}

    for (const e of events) {
      byType[e.event_type] = (byType[e.event_type] ?? 0) + 1
      bySeverity[e.severity] = (bySeverity[e.severity] ?? 0) + 1
    }

    return {
      total:       events.length,
      pending,
      byType,
      bySeverity,
      recentErrors: events.filter(e => e.severity !== 'info').slice(-10).reverse(),
    }
  } catch {
    return { total: 0, pending: 0, byType: {}, bySeverity: {}, recentErrors: [] }
  }
}
