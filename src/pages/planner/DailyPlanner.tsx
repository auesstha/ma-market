/**
 * DailyPlanner — Intelligent Daily Market Visit Planner
 *
 * Tabs:
 *   পরিকল্পনা  — planned visits for selected date
 *   পরামর্শ    — smart suggestions (sub-sections below)
 *   অগ্রগতি    — progress summary with confirmed collection from cashbook
 *
 * Suggestions sub-sections:
 *   1. আজকের মাল দেওয়া দোকান   — shops supplied on selected date (from transactions)
 *   2. আজকের প্রতিশ্রুতি         — payment promises due / overdue
 *   3. বকেয়া আদায়ের দোকান      — outstanding balances
 *   4. অন্যান্য পরামর্শ            — cheques, pending rates, relationships etc.
 *
 * Rules:
 *   • Does NOT create financial transactions.
 *   • Outstanding balance = authoritative v_shop_outstanding (never duplicated here).
 *   • Pending-rate deliveries shown separately — no invented amount.
 *   • Completed visits do not change financial balances.
 *   • Offline: read-only (useOnline check handled upstream in MobileLayout).
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────
interface Plan {
  id: string
  plan_date: string
  collection_target: number
  actual_cash: number
  actual_cheque_cashing: number
  status: string
  selected_markets: string[]
}

interface PlanVisit {
  id: string
  party_id: string
  party_name: string
  party_phone: string | null
  sequence_no: number
  purposes: string[]
  priority: string
  expected_collection: number
  status: string
  visit_outcome: string | null
  notes: string | null
  recommendation_reasons: string[]
  next_followup_date: string | null
}

/** Shop supplied on selected date — from fn_get_supplied_shops */
interface SuppliedShop {
  party_id: string
  party_name: string
  party_phone: string | null
  party_address: string | null
  sale_count: number
  confirmed_qty_kg: number
  pending_rate_qty_kg: number
  confirmed_sale_amount: number
  has_pending_rate: boolean
  invoice_refs: string[]
  already_planned: boolean
  already_collected: boolean          // has confirmed collection today
  collected_today: number             // confirmed amount collected today
}

interface Suggestion {
  party_id: string
  party_name: string
  party_phone: string | null
  market_area: string | null
  reasons: string[]
  priority: 'urgent' | 'high' | 'normal' | 'low'
  expected_collection: number
  already_planned: boolean
  layer: 'event' | 'relationship' | 'general'
}

/** Summary totals for progress tab */
interface DaySummary {
  total_collected: number
  collection_count: number
  shops_with_collection: number
  total_sales: number
  sales_count: number
}

type SuggestState = 'idle' | 'loading' | 'loaded' | 'error'
type SuggestSection = 'supplied' | 'promises' | 'outstanding' | 'other'

// ─── Helpers ─────────────────────────────────────────────────────────────────
function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function fmt(n: number) {
  return '৳' + Math.round(n).toLocaleString('en-IN')
}
function fmtKg(n: number) {
  return Math.round(n * 100) / 100 + ' কেজি'
}
function dayName(dateStr: string) {
  const days = ['রবিবার','সোমবার','মঙ্গলবার','বুধবার','বৃহস্পতিবার','শুক্রবার','শনিবার']
  return days[new Date(dateStr).getDay()]
}
function daysAgo(dateStr: string | null): number | null {
  if (!dateStr) return null
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000)
}

const PURPOSE_LABELS: Record<string, string> = {
  cash_collection:    'নগদ সংগ্রহ',
  cheque_collection:  'চেক গ্রহণ',
  cheque_cashing:     'চেক ভাঙানো',
  returned_cheque:    'ফেরত চেক উদ্ধার',
  product_delivery:   'পণ্য ডেলিভারি',
  new_sale:           'নতুন বিক্রয়',
  rate_finalization:  'রেট চূড়ান্ত',
  order_collection:   'অর্ডার সংগ্রহ',
  product_return:     'পণ্য ফেরত',
  balance_confirmation:'ব্যালেন্স নিশ্চিত',
  meeting:            'ব্যবসায়িক মিটিং',
  follow_up:          'ফলো-আপ',
  general:            'সাধারণ',
}

const PRIORITY_BADGE: Record<string, string> = {
  urgent: 'bg-red-100 text-red-700 border border-red-200',
  high:   'bg-orange-100 text-orange-700 border border-orange-200',
  normal: 'bg-blue-100 text-blue-700 border border-blue-200',
  low:    'bg-gray-100 text-gray-600 border border-gray-200',
}
const PRIORITY_LABEL: Record<string, string> = {
  urgent: 'জরুরি', high: 'উচ্চ', normal: 'স্বাভাবিক', low: 'কম',
}
const STATUS_DOT: Record<string, string> = {
  pending:     'bg-gray-300',
  in_progress: 'bg-blue-500',
  completed:   'bg-green-500',
  skipped:     'bg-yellow-400',
  rescheduled: 'bg-purple-400',
  cancelled:   'bg-red-300',
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function DailyPlanner() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()

  const [date, setDate]   = useState(() => params.get('date') ?? todayDhaka())
  const [tab, setTab]     = useState<'plan'|'suggest'|'progress'>('plan')
  const [suggestSection, setSuggestSection] = useState<SuggestSection>('supplied')

  // Plan & visits
  const [plan, setPlan]     = useState<Plan | null>(null)
  const [visits, setVisits] = useState<PlanVisit[]>([])
  const [loading, setLoading] = useState(true)

  // Today's supplied shops
  const [suppliedShops, setSuppliedShops] = useState<SuppliedShop[]>([])
  const [suppliedLoading, setSuppliedLoading] = useState(false)
  const [bulkAdding, setBulkAdding] = useState(false)

  // Suggestions (layer A/B/C — existing logic)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [suggestState, setSuggestState] = useState<SuggestState>('idle')
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const [_eventCount, setEventCount] = useState(0)

  // Today's confirmed collections (for auto-detect)
  const [collectionsToday, setCollectionsToday] = useState<Map<string, number>>(new Map())

  // Progress summary
  const [daySummary, setDaySummary] = useState<DaySummary | null>(null)

  // Add visit panel
  const [addingVisit, setAddingVisit] = useState(false)
  const [parties, setParties] = useState<{id:string;name:string;phone:string|null;market_area:string|null}[]>([])
  const [partyQ, setPartyQ] = useState('')
  const [selectedParty, setSelectedParty] = useState('')
  const [selectedPurposes, setSelectedPurposes] = useState<string[]>(['cash_collection'])
  const [selectedPriority, setSelectedPriority] = useState('normal')
  const [expectedCollection, setExpectedCollection] = useState('')
  const [savingVisit, setSavingVisit] = useState(false)
  const [filterStatus, setFilterStatus] = useState<string>('all')

  // ── Load plan + visits ───────────────────────────────────────────────────
  const loadPlan = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      let { data: planData } = await supabase
        .from('market_visit_plans')
        .select('*')
        .eq('plan_date', date)
        .eq('operator_id', profile.id)
        .single()

      if (!planData) {
        const { data: newPlan } = await supabase
          .from('market_visit_plans')
          .insert({ plan_date: date, operator_id: profile.id, created_by: profile.id })
          .select('*')
          .single()
        planData = newPlan
      }
      setPlan(planData as Plan)

      if (planData) {
        const { data: visitData } = await supabase
          .from('plan_visits')
          .select('id,party_id,sequence_no,purposes,priority,expected_collection,status,visit_outcome,notes,recommendation_reasons,next_followup_date,party:parties(name,phone)')
          .eq('plan_id', planData.id)
          .order('sequence_no')
          .order('priority', { ascending: false })

        setVisits((visitData ?? []).map((v: any) => ({
          ...v,
          party_name: v.party?.name ?? '—',
          party_phone: v.party?.phone ?? null,
          recommendation_reasons: v.recommendation_reasons ?? [],
        })))
      }
    } finally {
      setLoading(false)
    }
  }, [date, profile])

  // ── Load today's supplied shops ──────────────────────────────────────────
  const loadSuppliedShops = useCallback(async () => {
    if (!profile) return
    setSuppliedLoading(true)
    try {
      // Load supplied shops + today's collections in parallel
      const [{ data: supplied, error: supErr }, { data: colls }] = await Promise.all([
        supabase.rpc('fn_get_supplied_shops', { p_date: date }),
        supabase.rpc('fn_get_todays_collections', { p_date: date }),
      ])

      if (supErr) {
        // Fallback: query transactions directly if RPC not yet deployed
        console.warn('fn_get_supplied_shops not available, using fallback:', supErr.message)
        const { data: txns } = await supabase
          .from('transactions')
          .select('party_id,qty_out_kg,rate,amount_input,discount,rate_status,reference,party:parties(id,name,phone,address,status)')
          .eq('entry_type', 'sale')
          .eq('entry_date', date)
          .eq('is_deleted', false)
          .or('status.is.null,status.eq.posted')

        // Group by party
        const map = new Map<string, SuppliedShop>()
        for (const t of (txns ?? []) as any[]) {
          const pid = t.party_id
          if (!pid) continue
          const ex = map.get(pid)
          const qty = Number(t.qty_out_kg ?? 0)
          const isConfirmed = t.rate_status === 'confirmed'
          const amount = isConfirmed
            ? Number(t.amount_input ?? (qty * Number(t.rate ?? 0))) - Number(t.discount ?? 0)
            : 0
          if (ex) {
            ex.sale_count++
            if (isConfirmed) { ex.confirmed_qty_kg += qty; ex.confirmed_sale_amount += amount }
            else ex.pending_rate_qty_kg += qty
            if (!isConfirmed) ex.has_pending_rate = true
            if (t.reference && !ex.invoice_refs.includes(t.reference)) ex.invoice_refs.push(t.reference)
          } else {
            map.set(pid, {
              party_id: pid,
              party_name: t.party?.name ?? '—',
              party_phone: t.party?.phone ?? null,
              party_address: t.party?.address ?? null,
              sale_count: 1,
              confirmed_qty_kg: isConfirmed ? qty : 0,
              pending_rate_qty_kg: isConfirmed ? 0 : qty,
              confirmed_sale_amount: amount,
              has_pending_rate: !isConfirmed,
              invoice_refs: t.reference ? [t.reference] : [],
              already_planned: false,
              already_collected: false,
              collected_today: 0,
            })
          }
        }
        const list = Array.from(map.values()).sort((a, b) => b.confirmed_sale_amount - a.confirmed_sale_amount)
        setSuppliedShops(list)
        return
      }

      // Build collections map
      const collMap = new Map<string, number>()
      for (const c of (colls ?? []) as any[]) {
        collMap.set(c.party_id, Number(c.total_collected ?? 0))
      }
      setCollectionsToday(collMap)

      const plannedIds = new Set(visits.map(v => v.party_id))
      const list: SuppliedShop[] = (supplied ?? []).map((s: any) => ({
        party_id: s.party_id,
        party_name: s.party_name,
        party_phone: s.party_phone ?? null,
        party_address: s.party_address ?? null,
        sale_count: Number(s.sale_count),
        confirmed_qty_kg: Number(s.confirmed_qty_kg ?? 0),
        pending_rate_qty_kg: Number(s.pending_rate_qty_kg ?? 0),
        confirmed_sale_amount: Number(s.confirmed_sale_amount ?? 0),
        has_pending_rate: Boolean(s.has_pending_rate),
        invoice_refs: s.invoice_refs ?? [],
        already_planned: plannedIds.has(s.party_id),
        already_collected: collMap.has(s.party_id),
        collected_today: collMap.get(s.party_id) ?? 0,
      }))
      setSuppliedShops(list)
    } finally {
      setSuppliedLoading(false)
    }
  }, [date, profile, visits])

  // ── Load progress summary ────────────────────────────────────────────────
  const loadDaySummary = useCallback(async () => {
    const { data } = await supabase.rpc('fn_get_plan_collection_summary', { p_date: date })
    if (data && data.length > 0) {
      const d = data[0]
      setDaySummary({
        total_collected: Number(d.total_collected ?? 0),
        collection_count: Number(d.collection_count ?? 0),
        shops_with_collection: Number(d.shops_with_collection ?? 0),
        total_sales: Number(d.total_sales ?? 0),
        sales_count: Number(d.sales_count ?? 0),
      })
    }
  }, [date])

  // ── Load suggestions (multi-layer, existing logic) ──────────────────────
  const loadSuggestions = useCallback(async () => {
    if (!profile) return
    setSuggestState('loading')
    setSuggestError(null)
    setSuggestions([])
    const today = date
    const dow = (new Date(date).getDay() + 1) % 7
    try {
      const [
        { data: promises,       error: e1 },
        { data: dueCheques,     error: e2 },
        { data: bouncedCheques, error: e3 },
        { data: pendingRates,   error: e4 },
        { data: scheduleItems,  error: e5 },
        { data: prevIncomplete, error: e6 },
        { data: followups,      error: e7 },
        { data: activeOrders,   error: e8 },
        { data: overdueCommit,  error: e9 },
      ] = await Promise.all([
        supabase.from('payment_promises')
          .select('party_id,promised_amount,promised_date,party:parties(name,phone,address)')
          .lte('promised_date', today).eq('status', 'pending').limit(50),
        supabase.from('cheques')
          .select('party_id,amount,cheque_date,party:parties(name,phone,address)')
          .lte('cheque_date', today).eq('status', 'received').is('is_deleted', false).limit(50),
        supabase.from('cheques')
          .select('party_id,amount,party:parties(name,phone,address)')
          .eq('status', 'bounced').is('is_deleted', false).limit(30),
        supabase.from('transactions')
          .select('party_id,qty_out_kg,entry_date,party:parties(name,phone,address)')
          .eq('rate_status', 'pending').is('is_deleted', false)
          .not('party_id', 'is', null).limit(50),
        supabase.from('weekly_schedule_items')
          .select('party_id,market_area,priority,party:parties(name,phone,address)')
          .eq('operator_id', profile.id).eq('day_of_week', dow).eq('is_active', true).limit(30),
        supabase.from('plan_visits')
          .select('party_id,purposes,priority,expected_collection,party:parties(name,phone,address),plan:market_visit_plans(plan_date)')
          .eq('status', 'pending')
          .lt('created_at', today + 'T00:00:00').limit(20),
        supabase.from('plan_visits')
          .select('party_id,party:parties(name,phone,address)')
          .eq('next_followup_date', today).neq('status', 'cancelled').limit(20),
        supabase.from('market_orders')
          .select('party_id,expected_delivery,party:parties(name,phone,address)')
          .in('status', ['confirmed','pending']).is('is_deleted', false)
          .lte('expected_delivery', today).limit(30),
        supabase.from('customer_commitments')
          .select('party_id,description,due_date,party:parties(name,phone,address)')
          .eq('direction', 'us_to_customer')
          .in('status', ['pending','partial'])
          .lte('due_date', today).limit(30),
      ])

      const errors = [e1,e2,e3,e4,e5,e6,e7,e8,e9].filter(Boolean)
      if (errors.length > 0) console.warn('Suggestion query errors:', errors.map(e => e?.message))

      const { data: outstanding, error: eOut } = await supabase
        .from('v_shop_outstanding')
        .select('party_id,party_name,phone,address,balance,last_sale_date,last_collection_date,days_since_sale,days_since_collection,pending_rate_count,sale_count')
        .eq('status', 'active')
        .order('balance', { ascending: false })
        .limit(100)

      if (eOut) console.warn('Outstanding query error:', eOut.message)

      const thirtyDaysAgo = new Date(date)
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
      const thirtyDaysAgoStr = thirtyDaysAgo.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })

      const { data: recentVisits } = await supabase
        .from('plan_visits')
        .select('party_id,completed_at,plan:market_visit_plans(plan_date)')
        .eq('status', 'completed')
        .gte('completed_at', thirtyDaysAgoStr + 'T00:00:00')
        .order('completed_at', { ascending: false })

      const lastVisitMap = new Map<string, string>()
      for (const v of (recentVisits ?? []) as any[]) {
        const pid = v.party_id
        if (!lastVisitMap.has(pid)) {
          lastVisitMap.set(pid, v.plan?.plan_date ?? v.completed_at?.substring(0,10))
        }
      }

      const map = new Map<string, Suggestion>()
      function add(
        partyId: string, name: string, phone: string|null, area: string|null,
        reason: string, priority: 'urgent'|'high'|'normal'|'low',
        amount = 0, layer: 'event'|'relationship'|'general' = 'event'
      ) {
        if (!partyId || !name) return
        const ex = map.get(partyId)
        if (ex) {
          if (!ex.reasons.includes(reason)) ex.reasons.push(reason)
          ex.expected_collection += amount
          const ord = { urgent:0, high:1, normal:2, low:3 }
          if (ord[priority] < ord[ex.priority]) ex.priority = priority
          const lOrd = { event:0, relationship:1, general:2 }
          if (lOrd[layer] < lOrd[ex.layer]) ex.layer = layer
        } else {
          map.set(partyId, {
            party_id: partyId, party_name: name, party_phone: phone, market_area: area,
            reasons: [reason], priority, expected_collection: amount,
            already_planned: false, layer,
          })
        }
      }

      let layerACount = 0
      ;(promises ?? []).forEach((p: any) => {
        const isOverdue = p.promised_date < today
        add(p.party_id, p.party?.name, p.party?.phone, p.party?.address,
          isOverdue ? `💰 বিলম্বিত প্রতিশ্রুতি (${p.promised_date})` : '💰 আজকের প্রতিশ্রুতি',
          isOverdue ? 'urgent' : 'high', Number(p.promised_amount), 'event')
        layerACount++
      })
      ;(dueCheques ?? []).forEach((c: any) => {
        const isOverdue = c.cheque_date < today
        add(c.party_id, c.party?.name, c.party?.phone, c.party?.address,
          isOverdue ? `🏦 বিলম্বিত চেক (${c.cheque_date})` : '🏦 আজকের চেক ভাঙানো',
          isOverdue ? 'urgent' : 'high', Number(c.amount), 'event')
        layerACount++
      })
      ;(bouncedCheques ?? []).forEach((c: any) => {
        add(c.party_id, c.party?.name, c.party?.phone, null,
          '⚠️ ফেরত চেক উদ্ধার', 'urgent', Number(c.amount), 'event')
        layerACount++
      })
      ;(pendingRates ?? []).forEach((t: any) => {
        add(t.party_id, t.party?.name, t.party?.phone, null,
          `📋 রেট বাকি (${t.entry_date})`, 'high', 0, 'event')
        layerACount++
      })
      ;(scheduleItems ?? []).forEach((s: any) => {
        const pid = s.party_id ?? ''
        const name = s.party?.name ?? s.market_area ?? '—'
        add(pid, name, s.party?.phone, s.market_area,
          '📅 সাপ্তাহিক সূচি', (s.priority as any) ?? 'normal', 0, 'event')
        if (pid) layerACount++
      })
      ;(prevIncomplete ?? []).forEach((v: any) => {
        add(v.party_id, v.party?.name, v.party?.phone, null,
          `🔄 অসম্পূর্ণ ভিজিট (${v.plan?.plan_date ?? 'পূর্ববর্তী'})`,
          'high', Number(v.expected_collection ?? 0), 'event')
        layerACount++
      })
      ;(followups ?? []).forEach((v: any) => {
        add(v.party_id, v.party?.name, v.party?.phone, null,
          '🗓️ ফলো-আপ নির্ধারিত', 'normal', 0, 'event')
        layerACount++
      })
      ;(activeOrders ?? []).forEach((o: any) => {
        add(o.party_id, o.party?.name, o.party?.phone, o.party?.address,
          `🛍️ অর্ডার ডেলিভারি (${o.expected_delivery ?? 'নির্ধারিত'})`,
          'high', 0, 'event')
        layerACount++
      })
      ;(overdueCommit ?? []).forEach((c: any) => {
        add(c.party_id, c.party?.name, c.party?.phone, c.party?.address,
          `🤝 আমাদের প্রতিশ্রুতি বাকি: ${c.description}`,
          'high', 0, 'event')
        layerACount++
      })
      setEventCount(layerACount)

      for (const shop of (outstanding ?? []) as any[]) {
        const pid = shop.party_id
        const name = shop.party_name
        const phone = shop.phone
        const area = shop.address
        const balance = Number(shop.balance ?? 0)
        const daysSinceSale = shop.days_since_sale != null ? Number(shop.days_since_sale) : null
        const lastVisitDate = lastVisitMap.get(pid)
        const daysSinceVisit = lastVisitDate ? daysAgo(lastVisitDate) : null

        if (balance > 50000) {
          add(pid, name, phone, area,
            `💰 বকেয়া ${fmt(balance)} — সংগ্রহ সুযোগ`,
            'high', balance * 0.3, 'relationship')
        } else if (balance > 10000) {
          add(pid, name, phone, area,
            `💰 বকেয়া ${fmt(balance)}`,
            'normal', 0, 'relationship')
        }
        if (daysSinceSale !== null && daysSinceSale >= 30 && shop.sale_count > 0) {
          add(pid, name, phone, area,
            `📉 ${daysSinceSale} দিন ধরে কেনাকাটা নেই`,
            daysSinceSale >= 60 ? 'high' : 'normal', 0, 'relationship')
        }
        if (daysSinceVisit === null || daysSinceVisit >= 14) {
          const visitMsg = daysSinceVisit === null ? '🤝 কোনো ভিজিট রেকর্ড নেই' : `🤝 ${daysSinceVisit} দিন ধরে ভিজিট নেই`
          add(pid, name, phone, area, visitMsg, 'low', 0, 'relationship')
        }
        if (Number(shop.pending_rate_count ?? 0) > 0) {
          add(pid, name, phone, area, `📋 ${shop.pending_rate_count}টি রেট বাকি`, 'normal', 0, 'relationship')
        }
      }

      if (map.size < 5) {
        for (const shop of (outstanding ?? []) as any[]) {
          const pid = shop.party_id
          if (!map.has(pid)) {
            add(pid, shop.party_name, shop.phone, shop.address,
              '🏪 নিয়মিত সম্পর্ক রক্ষা ভিজিট', 'low', 0, 'general')
          }
        }
      }

      const plannedIds = new Set(visits.map(v => v.party_id))
      const result = Array.from(map.values())
        .map(s => ({ ...s, already_planned: plannedIds.has(s.party_id) }))

      const pOrd = { urgent:0, high:1, normal:2, low:3 }
      const lOrd = { event:0, relationship:1, general:2 }
      result.sort((a, b) => {
        const pd = pOrd[a.priority] - pOrd[b.priority]
        if (pd !== 0) return pd
        return lOrd[a.layer] - lOrd[b.layer]
      })
      setSuggestions(result)
      setSuggestState('loaded')
    } catch (err) {
      setSuggestError(err instanceof Error ? err.message : 'অজানা ত্রুটি')
      setSuggestState('error')
    }
  }, [date, profile, visits])

  useEffect(() => { loadPlan() }, [loadPlan])
  useEffect(() => {
    if (tab === 'suggest') {
      loadSuppliedShops()
      loadSuggestions()
    }
    if (tab === 'progress') loadDaySummary()
  }, [tab, date]) // eslint-disable-line react-hooks/exhaustive-deps

  // Update already_planned on supplied shops when visits change
  useEffect(() => {
    if (suppliedShops.length === 0) return
    const plannedIds = new Set(visits.map(v => v.party_id))
    setSuppliedShops(prev => prev.map(s => ({ ...s, already_planned: plannedIds.has(s.party_id) })))
  }, [visits]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load parties for manual add
  useEffect(() => {
    supabase.from('parties').select('id,name,phone,address')
      .eq('type', 'customer').eq('status', 'active').order('name')
      .then(({ data }) => setParties((data ?? []).map((p: any) => ({
        id: p.id, name: p.name, phone: p.phone, market_area: p.address
      }))))
  }, [])

  // ── Core: add visit to plan ───────────────────────────────────────────────
  async function addVisit(partyId?: string, extraPurposes?: string[], extraPriority?: string, extraAmount?: number) {
    if (!plan || !profile) return
    const pid = partyId ?? selectedParty
    if (!pid) return

    // Check for existing active visit (avoid duplicates)
    const existing = visits.find(v => v.party_id === pid && !['cancelled','rescheduled'].includes(v.status))
    if (existing) {
      // Already planned — just mark in UI
      return
    }

    setSavingVisit(true)
    try {
      const maxSeq = visits.length > 0 ? Math.max(...visits.map(v => v.sequence_no)) : 0
      const { data: newVisit, error } = await supabase.from('plan_visits').insert({
        plan_id: plan.id,
        party_id: pid,
        sequence_no: maxSeq + 1,
        purposes: extraPurposes ?? selectedPurposes,
        priority: extraPriority ?? selectedPriority,
        expected_collection: extraAmount ?? (parseFloat(expectedCollection) || 0),
        is_recommended: !!partyId,
        created_by: profile.id,
      }).select('id,party_id,sequence_no,purposes,priority,expected_collection,status,visit_outcome,notes,recommendation_reasons,next_followup_date,party:parties(name,phone)').single()

      if (error) {
        // Duplicate constraint hit — already planned
        console.warn('Duplicate visit attempt ignored:', error.message)
        return
      }

      if (newVisit) {
        const v = newVisit as any
        setVisits(prev => [...prev, {
          ...v,
          party_name: v.party?.name ?? '—',
          party_phone: v.party?.phone ?? null,
          recommendation_reasons: [],
        }])
      }
      setSelectedParty(''); setExpectedCollection('')
      setSelectedPurposes(['cash_collection']); setSelectedPriority('normal')
      setAddingVisit(false)
    } finally {
      setSavingVisit(false)
    }
  }

  async function addSuggestion(s: Suggestion) {
    const purposes: string[] = []
    if (s.reasons.some(r => r.includes('প্রতিশ্রুতি')))    purposes.push('cash_collection')
    if (s.reasons.some(r => r.includes('চেক ভাঙানো')))      purposes.push('cheque_cashing')
    if (s.reasons.some(r => r.includes('ফেরত চেক')))         purposes.push('returned_cheque')
    if (s.reasons.some(r => r.includes('রেট বাকি')))         purposes.push('rate_finalization')
    if (s.reasons.some(r => r.includes('ফলো-আপ')))           purposes.push('follow_up')
    if (s.reasons.some(r => r.includes('অর্ডার')))            purposes.push('order_collection')
    if (s.reasons.some(r => r.includes('বকেয়া')))             purposes.push('cash_collection')
    if (s.reasons.some(r => r.includes('ভিজিট নেই') || r.includes('সম্পর্ক'))) purposes.push('meeting')
    if (purposes.length === 0) purposes.push('general')
    await addVisit(s.party_id, purposes, s.priority, s.expected_collection)
    setSuggestions(prev => prev.map(x => x.party_id === s.party_id ? { ...x, already_planned: true } : x))
  }

  /** Add a supplied shop to plan */
  async function addSuppliedShop(s: SuppliedShop) {
    const purposes: string[] = ['cash_collection']
    if (s.has_pending_rate) purposes.push('rate_finalization')
    const amount = s.confirmed_sale_amount > 0 ? s.confirmed_sale_amount * 0.5 : 0  // advisory only
    await addVisit(s.party_id, purposes, 'high', amount)
    setSuppliedShops(prev => prev.map(x => x.party_id === s.party_id ? { ...x, already_planned: true } : x))
  }

  /** Bulk add all supplied shops not yet planned */
  async function bulkAddSupplied() {
    const toAdd = suppliedShops.filter(s => !s.already_planned)
    if (toAdd.length === 0) return
    setBulkAdding(true)
    try {
      for (const s of toAdd) {
        await addSuppliedShop(s)
      }
    } finally {
      setBulkAdding(false)
    }
  }

  // ── Progress helpers ──────────────────────────────────────────────────────
  const totalPlanned  = visits.length
  const completed     = visits.filter(v => v.status === 'completed').length
  const skipped       = visits.filter(v => v.status === 'skipped').length
  const rescheduled   = visits.filter(v => v.status === 'rescheduled').length
  const remaining     = visits.filter(v => ['pending','in_progress'].includes(v.status)).length
  const totalExpected = visits.reduce((s,v) => s + v.expected_collection, 0)
  const actualTotal   = daySummary?.total_collected ?? ((plan?.actual_cash ?? 0) + (plan?.actual_cheque_cashing ?? 0))
  const targetPct     = plan?.collection_target ? Math.min(100, Math.round(actualTotal / plan.collection_target * 100)) : 0

  const filteredVisits = filterStatus === 'all' ? visits : visits.filter(v => v.status === filterStatus)
  const isToday = date === todayDhaka()

  // Suggestion sub-counts
  const promiseSuggestions    = suggestions.filter(s => s.reasons.some(r => r.includes('প্রতিশ্রুতি') || r.includes('চেক') || r.includes('ফেরত চেক')))
  const outstandingSuggestions = suggestions.filter(s => s.layer === 'relationship')
  const otherSuggestions      = suggestions.filter(s => !promiseSuggestions.includes(s) && !outstandingSuggestions.includes(s))
  const unplannedSupplied     = suppliedShops.filter(s => !s.already_planned).length

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50 pb-24">

      {/* Header */}
      <div className="bg-gradient-to-r from-green-700 to-emerald-600 px-4 pt-10 pb-5 text-white">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-xl font-bold">🗺️ দৈনিক বাজার পরিকল্পনা</h1>
            <p className="text-green-100 text-xs mt-0.5">{dayName(date)}, {date}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => navigate('/planner/schedule')}
              className="bg-white/20 text-white text-xs px-3 py-1.5 rounded-xl">সূচি</button>
            <button onClick={() => navigate('/planner/promises')}
              className="bg-white/20 text-white text-xs px-3 py-1.5 rounded-xl">প্রতিশ্রুতি</button>
          </div>
        </div>

        {/* Date navigator */}
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => { const d = new Date(date); d.setDate(d.getDate()-1); setDate(d.toLocaleDateString('en-CA',{timeZone:'Asia/Dhaka'})) }}
            className="bg-white/20 w-8 h-8 rounded-lg text-sm font-bold flex items-center justify-center">‹
          </button>
          <input type="date" value={date} onChange={e => setDate(e.target.value)}
            className="flex-1 bg-white/20 text-white text-sm text-center rounded-xl px-3 py-1.5 border border-white/30 [color-scheme:dark]" />
          <button
            onClick={() => { const d = new Date(date); d.setDate(d.getDate()+1); setDate(d.toLocaleDateString('en-CA',{timeZone:'Asia/Dhaka'})) }}
            className="bg-white/20 w-8 h-8 rounded-lg text-sm font-bold flex items-center justify-center">›
          </button>
          {!isToday && (
            <button onClick={() => setDate(todayDhaka())}
              className="bg-white/20 text-white text-xs px-2 py-1 rounded-lg">আজ</button>
          )}
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-lg font-bold">{totalPlanned}</div>
            <div className="text-xs text-green-100">মোট</div>
          </div>
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-lg font-bold text-green-200">{completed}</div>
            <div className="text-xs text-green-100">সম্পন্ন</div>
          </div>
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-lg font-bold text-yellow-200">{remaining}</div>
            <div className="text-xs text-green-100">বাকি</div>
          </div>
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-sm font-bold">{fmt(actualTotal)}</div>
            <div className="text-xs text-green-100">আদায়</div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-white border-b border-gray-200">
        {(['plan','suggest','progress'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex-1 py-3 text-sm font-semibold transition ${tab===t ? 'text-green-700 border-b-2 border-green-700' : 'text-gray-500'}`}>
            {t==='plan'
              ? `📋 পরিকল্পনা`
              : t==='suggest'
                ? `💡 পরামর্শ${suppliedShops.length > 0 ? ` (${suppliedShops.length})` : ''}`
                : '📊 অগ্রগতি'}
          </button>
        ))}
      </div>

      <div className="px-4 pt-4">

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* PLAN TAB                                                          */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {tab === 'plan' && (
          <div className="space-y-3">
            {/* Filter bar */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {[['all','সব'],['pending','বাকি'],['completed','সম্পন্ন'],['skipped','এড়ানো'],['rescheduled','পুনর্নির্ধারিত']].map(([k,l]) => (
                <button key={k} onClick={() => setFilterStatus(k)}
                  className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition ${filterStatus===k ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                  {l}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="text-center py-16 text-gray-400">লোড হচ্ছে...</div>
            ) : filteredVisits.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <div className="text-4xl mb-3">🗺️</div>
                <p className="text-sm">{filterStatus==='all' ? 'কোনো পরিকল্পনা নেই' : 'এই ফিল্টারে কিছু নেই'}</p>
                {filterStatus === 'all' && (
                  <div className="mt-4 flex flex-col gap-2 items-center">
                    <button onClick={() => setAddingVisit(true)}
                      className="bg-green-700 text-white px-5 py-2 rounded-xl text-sm font-medium">
                      + দোকান যোগ করুন
                    </button>
                    <button onClick={() => { setTab('suggest'); setSuggestSection('supplied') }}
                      className="text-green-700 text-sm font-medium">
                      💡 আজকের মাল দেওয়া দোকান দেখুন →
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredVisits.map((visit, idx) => (
                <div key={visit.id}
                  onClick={() => navigate(`/planner/visit/${visit.id}`)}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 active:bg-gray-50 cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-full bg-green-100 text-green-800 text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                      {visit.sequence_no || idx+1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-gray-900 text-sm">{visit.party_name}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${PRIORITY_BADGE[visit.priority]}`}>
                          {PRIORITY_LABEL[visit.priority]}
                        </span>
                        <span className={`w-2 h-2 rounded-full ${STATUS_DOT[visit.status] ?? 'bg-gray-200'}`} />
                      </div>
                      {visit.party_phone && <p className="text-xs text-gray-500 mt-0.5">{visit.party_phone}</p>}
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {visit.purposes.slice(0,3).map(p => (
                          <span key={p} className="text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full">{PURPOSE_LABELS[p] ?? p}</span>
                        ))}
                        {visit.purposes.length > 3 && <span className="text-xs text-gray-400">+{visit.purposes.length-3}</span>}
                      </div>
                      {visit.expected_collection > 0 && (
                        <p className="text-xs text-gray-500 mt-1">প্রত্যাশিত: <span className="font-semibold text-green-700">{fmt(visit.expected_collection)}</span></p>
                      )}
                      {/* Show if already collected today */}
                      {collectionsToday.has(visit.party_id) && (
                        <p className="text-xs text-green-600 mt-0.5 font-medium">
                          ✅ আজকের পেমেন্ট: {fmt(collectionsToday.get(visit.party_id)!)}
                        </p>
                      )}
                      {visit.visit_outcome && (
                        <span className="inline-block mt-1 text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">{visit.visit_outcome}</span>
                      )}
                    </div>
                    {visit.party_phone && (
                      <a href={`tel:${visit.party_phone}`} onClick={e => e.stopPropagation()}
                        className="w-9 h-9 bg-green-50 rounded-full flex items-center justify-center text-green-700 flex-shrink-0">
                        📞
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}

            {/* Add visit */}
            {!addingVisit ? (
              <button onClick={() => setAddingVisit(true)}
                className="w-full py-3 border-2 border-dashed border-green-200 text-green-700 rounded-2xl text-sm font-medium hover:border-green-400 transition">
                + দোকান যোগ করুন
              </button>
            ) : (
              <div className="bg-white rounded-2xl border border-green-200 shadow-sm p-4 space-y-3">
                <p className="text-sm font-semibold text-gray-700">নতুন ভিজিট যোগ</p>
                <input type="text" value={partyQ} onChange={e => setPartyQ(e.target.value)}
                  placeholder="দোকানের নাম খুঁজুন..."
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                {partyQ.length > 1 && (
                  <div className="max-h-40 overflow-y-auto border border-gray-100 rounded-xl divide-y">
                    {parties.filter(p => p.name.toLowerCase().includes(partyQ.toLowerCase())).slice(0,8).map(p => (
                      <button key={p.id} onClick={() => { setSelectedParty(p.id); setPartyQ(p.name) }}
                        className={`w-full text-left px-3 py-2 text-sm hover:bg-green-50 ${selectedParty===p.id ? 'bg-green-50 font-semibold' : ''}`}>
                        {p.name}{p.market_area ? <span className="text-gray-400 ml-1 text-xs">· {p.market_area}</span> : ''}
                      </button>
                    ))}
                  </div>
                )}
                <div>
                  <p className="text-xs text-gray-500 mb-1">উদ্দেশ্য</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(PURPOSE_LABELS).map(([k,l]) => (
                      <button key={k}
                        onClick={() => setSelectedPurposes(prev => prev.includes(k) ? prev.filter(x=>x!==k) : [...prev,k])}
                        className={`text-xs px-2.5 py-1 rounded-full font-medium transition ${selectedPurposes.includes(k) ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  {Object.entries(PRIORITY_LABEL).map(([k,l]) => (
                    <button key={k} onClick={() => setSelectedPriority(k)}
                      className={`flex-1 text-xs py-1.5 rounded-xl font-medium transition ${selectedPriority===k ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                      {l}
                    </button>
                  ))}
                </div>
                <input type="number" inputMode="numeric" value={expectedCollection}
                  onChange={e => setExpectedCollection(e.target.value)}
                  placeholder="প্রত্যাশিত সংগ্রহ (টাকা)"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                <div className="flex gap-2">
                  <button onClick={() => { setAddingVisit(false); setSelectedParty(''); setPartyQ('') }}
                    className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
                  <button onClick={() => addVisit()} disabled={!selectedParty || savingVisit}
                    className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                    {savingVisit ? 'যোগ হচ্ছে...' : 'যোগ করুন'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* SUGGESTIONS TAB                                                   */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {tab === 'suggest' && (
          <div className="space-y-3">

            {/* Sub-section tabs */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {([
                ['supplied',    `📦 মাল দেওয়া (${suppliedShops.length})`],
                ['promises',    `💰 প্রতিশ্রুতি (${promiseSuggestions.length})`],
                ['outstanding', `🔴 বকেয়া (${outstandingSuggestions.length})`],
                ['other',       `💡 অন্যান্য (${otherSuggestions.length})`],
              ] as [SuggestSection, string][]).map(([k, l]) => (
                <button key={k} onClick={() => {
                  setSuggestSection(k)
                  if (k !== 'supplied' && suggestState === 'idle') loadSuggestions()
                }}
                  className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition ${suggestSection===k ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                  {l}
                </button>
              ))}
            </div>

            {/* ── Sub-section: আজকের মাল দেওয়া দোকান ───────────────── */}
            {suggestSection === 'supplied' && (
              <div className="space-y-3">
                <div className="bg-green-50 border border-green-200 rounded-2xl px-4 py-3">
                  <p className="text-xs font-semibold text-green-800 mb-0.5">
                    📦 আজ যাদের মাল দেওয়া হয়েছে — {date}
                  </p>
                  <p className="text-xs text-green-600">
                    শুধুমাত্র অনুমোদিত/পোস্টেড বিক্রয়। বাতিল ও অনুমোদন-অপেক্ষমান বাদ।
                  </p>
                </div>

                {suppliedLoading && (
                  <div className="text-center py-10">
                    <div className="w-7 h-7 border-4 border-green-700 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    <p className="text-xs text-gray-400">লোড হচ্ছে...</p>
                  </div>
                )}

                {!suppliedLoading && suppliedShops.length === 0 && (
                  <div className="text-center py-10 text-gray-400">
                    <div className="text-3xl mb-2">📭</div>
                    <p className="text-sm">{date} তারিখে কোনো অনুমোদিত বিক্রয় নেই।</p>
                    <button onClick={loadSuppliedShops}
                      className="mt-3 text-green-700 text-xs font-medium border border-green-200 px-3 py-1.5 rounded-xl">
                      🔄 পুনরায় লোড করুন
                    </button>
                  </div>
                )}

                {!suppliedLoading && suppliedShops.length > 0 && (
                  <>
                    {/* Bulk add banner */}
                    {unplannedSupplied > 0 && (
                      <div className="bg-green-700 text-white rounded-2xl p-3 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold">{unplannedSupplied}টি দোকান পরিকল্পনায় নেই</p>
                          <p className="text-xs text-green-100">সব একসাথে পরিকল্পনায় যোগ করুন</p>
                        </div>
                        <button onClick={bulkAddSupplied} disabled={bulkAdding}
                          className="bg-white text-green-700 text-xs px-3 py-2 rounded-xl font-bold disabled:opacity-60">
                          {bulkAdding ? 'যোগ হচ্ছে...' : 'সব যোগ করুন'}
                        </button>
                      </div>
                    )}

                    {suppliedShops.map(s => (
                      <div key={s.party_id} className={`bg-white rounded-2xl border shadow-sm p-4 ${
                        s.already_collected ? 'border-green-200' : 'border-gray-100'
                      }`}>
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-gray-900 text-sm">{s.party_name}</span>
                              {s.already_planned && (
                                <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">✓ পরিকল্পিত</span>
                              )}
                              {s.has_pending_rate && (
                                <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full">রেট বাকি</span>
                              )}
                            </div>
                            {s.party_address && <p className="text-xs text-gray-500 mt-0.5">{s.party_address}</p>}

                            {/* Supply details */}
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              {s.confirmed_qty_kg > 0 && (
                                <div className="bg-gray-50 rounded-xl p-2 text-center">
                                  <div className="text-sm font-bold text-gray-800">{fmtKg(s.confirmed_qty_kg)}</div>
                                  <div className="text-xs text-gray-500">নিশ্চিত পরিমাণ</div>
                                </div>
                              )}
                              {s.pending_rate_qty_kg > 0 && (
                                <div className="bg-yellow-50 rounded-xl p-2 text-center">
                                  <div className="text-sm font-bold text-yellow-700">{fmtKg(s.pending_rate_qty_kg)}</div>
                                  <div className="text-xs text-gray-500">রেট বাকি পরিমাণ</div>
                                </div>
                              )}
                            </div>

                            {s.confirmed_sale_amount > 0 && (
                              <p className="text-xs text-gray-600 mt-1.5">
                                বিক্রয় মূল্য: <span className="font-semibold text-gray-800">{fmt(s.confirmed_sale_amount)}</span>
                                <span className="text-gray-400 ml-1">({s.sale_count}টি ইনভয়েস)</span>
                              </p>
                            )}

                            {/* Collection status */}
                            {s.already_collected ? (
                              <div className="mt-2 bg-green-50 border border-green-200 rounded-xl px-3 py-1.5 flex items-center gap-2">
                                <span className="text-green-600 text-sm">✅</span>
                                <div>
                                  <p className="text-xs font-semibold text-green-700">আজকের পেমেন্ট পাওয়া গেছে</p>
                                  <p className="text-xs text-green-600">{fmt(s.collected_today)} আদায় হয়েছে</p>
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-orange-600 mt-1.5 font-medium">⏳ এখনো আদায় হয়নি</p>
                            )}

                            {/* Invoice refs */}
                            {s.invoice_refs.length > 0 && (
                              <p className="text-xs text-gray-400 mt-1">
                                {s.invoice_refs.slice(0,2).join(', ')}{s.invoice_refs.length > 2 ? ` +${s.invoice_refs.length-2}` : ''}
                              </p>
                            )}
                          </div>

                          {/* Action buttons */}
                          <div className="flex flex-col gap-1.5 flex-shrink-0">
                            {s.party_phone && (
                              <a href={`tel:${s.party_phone}`}
                                className="w-9 h-9 bg-green-50 rounded-full flex items-center justify-center text-green-700 text-sm">📞</a>
                            )}
                            <button onClick={() => navigate(`/ledger/customer/${s.party_id}`)}
                              className="w-9 h-9 bg-blue-50 rounded-full flex items-center justify-center text-blue-700 text-sm">📊</button>
                            {!s.already_planned && (
                              <button onClick={() => addSuppliedShop(s)}
                                disabled={savingVisit}
                                className="w-9 h-9 bg-green-700 rounded-full flex items-center justify-center text-white text-sm font-bold disabled:opacity-50"
                                title="পরিকল্পনায় যোগ করুন">+</button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}

                    <button onClick={loadSuppliedShops}
                      className="w-full text-center text-xs text-gray-400 py-2">🔄 পুনরায় লোড করুন</button>
                  </>
                )}
              </div>
            )}

            {/* ── Sub-section: প্রতিশ্রুতি ──────────────────────────── */}
            {suggestSection === 'promises' && (
              <div className="space-y-3">
                <p className="text-xs text-gray-500 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                  💰 আজকের ও বিলম্বিত পেমেন্ট প্রতিশ্রুতি, চেক ভাঙানো এবং ফেরত চেক।
                </p>
                {renderSuggestionList(promiseSuggestions)}
              </div>
            )}

            {/* ── Sub-section: বকেয়া ───────────────────────────────── */}
            {suggestSection === 'outstanding' && (
              <div className="space-y-3">
                <p className="text-xs text-gray-500 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                  🔴 উল্লেখযোগ্য বকেয়া ব্যালেন্স বা দীর্ঘদিন আদায় হয়নি এমন দোকান।
                  ব্যালেন্স Shop Ledger থেকে নেওয়া — এখানে আলাদা হিসাব করা হয় না।
                </p>
                {renderSuggestionList(outstandingSuggestions)}
              </div>
            )}

            {/* ── Sub-section: অন্যান্য ─────────────────────────────── */}
            {suggestSection === 'other' && (
              <div className="space-y-3">
                <p className="text-xs text-gray-500 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">
                  💡 সাপ্তাহিক সূচি, অর্ডার ডেলিভারি, রেট বাকি, সম্পর্ক ভিজিট।
                </p>
                {renderSuggestionList(otherSuggestions)}
                {suggestState === 'idle' && (
                  <div className="text-center py-8">
                    <button onClick={loadSuggestions}
                      className="bg-green-700 text-white px-6 py-3 rounded-xl text-sm font-semibold">
                      💡 পরামর্শ তৈরি করুন
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* PROGRESS TAB                                                      */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {tab === 'progress' && (
          <div className="space-y-4">

            {/* Confirmed collection (from cashbook) */}
            {daySummary && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <p className="text-xs font-semibold text-gray-500 mb-3">
                  💵 নিশ্চিত আদায় — {date}
                  <span className="text-gray-400 font-normal ml-1">(ক্যাশবুক থেকে)</span>
                </p>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-green-50 rounded-xl p-3">
                    <div className="font-bold text-green-700 text-lg">{fmt(daySummary.total_collected)}</div>
                    <div className="text-xs text-gray-500">মোট আদায়</div>
                  </div>
                  <div className="bg-blue-50 rounded-xl p-3">
                    <div className="font-bold text-blue-700">{daySummary.shops_with_collection}</div>
                    <div className="text-xs text-gray-500">দোকান</div>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3">
                    <div className="font-bold text-gray-700">{daySummary.collection_count}</div>
                    <div className="text-xs text-gray-500">এন্ট্রি</div>
                  </div>
                </div>
              </div>
            )}

            {/* Today's sales (from cashbook) */}
            {daySummary && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <p className="text-xs font-semibold text-gray-500 mb-3">🛒 আজকের বিক্রয় — {date}</p>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="bg-indigo-50 rounded-xl p-3">
                    <div className="font-bold text-indigo-700 text-lg">{fmt(daySummary.total_sales)}</div>
                    <div className="text-xs text-gray-500">মোট বিক্রয়</div>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3">
                    <div className="font-bold text-gray-700">{suppliedShops.length}</div>
                    <div className="text-xs text-gray-500">দোকান সংখ্যা</div>
                  </div>
                </div>
              </div>
            )}

            {/* Visit progress */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <p className="text-sm font-semibold text-gray-700 mb-3">ভিজিট অগ্রগতি</p>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  ['সম্পন্ন', completed, 'text-green-700'],
                  ['বাকি', remaining, 'text-blue-700'],
                  ['এড়ানো', skipped, 'text-yellow-700'],
                  ['পুনর্নির্ধারিত', rescheduled, 'text-purple-700'],
                  ['মোট', totalPlanned, 'text-gray-700'],
                  ['প্রত্যাশিত', '', 'text-green-700'],
                ].map(([label, val, cls], i) => (
                  <div key={i} className="bg-gray-50 rounded-xl p-2">
                    <div className={`text-lg font-bold ${cls}`}>{i===5 ? fmt(totalExpected) : val}</div>
                    <div className="text-xs text-gray-500">{label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Collection target progress */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <p className="text-sm font-semibold text-gray-700 mb-3">সংগ্রহ লক্ষ্যমাত্রা</p>
              {plan?.collection_target ? (
                <>
                  <div className="flex justify-between text-xs text-gray-500 mb-1">
                    <span>অর্জিত: {fmt(actualTotal)}</span>
                    <span>লক্ষ্য: {fmt(plan.collection_target)}</span>
                  </div>
                  <div className="h-3 bg-gray-100 rounded-full overflow-hidden mb-3">
                    <div className="h-full bg-green-600 rounded-full transition-all" style={{ width: `${targetPct}%` }} />
                  </div>
                  <p className="text-center text-sm font-bold text-green-700">{targetPct}% অর্জিত</p>
                </>
              ) : (
                <p className="text-sm text-gray-400 text-center">লক্ষ্যমাত্রা নির্ধারিত নেই</p>
              )}
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800">
              <p className="font-semibold mb-1">📌 সংগ্রহ গণনা নিয়ম</p>
              <p>✓ ক্যাশবুকে পোস্ট হওয়া customer_collection + customer_advance</p>
              <p>✗ নতুন চেক গ্রহণ — প্রকৃত সংগ্রহ নয়</p>
              <p>✗ ভবিষ্যৎ প্রতিশ্রুতি — প্রকৃত সংগ্রহ নয়</p>
              <p>✗ রেট-বাকি ডেলিভারি — আর্থিক মূল্য নির্ধারিত নয়</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => navigate('/ledger/cashbook')}
                className="bg-white border border-gray-200 rounded-2xl py-3 text-sm text-center font-medium text-gray-700">
                ক্যাশবুক দেখুন
              </button>
              <button onClick={() => navigate('/cheques')}
                className="bg-white border border-gray-200 rounded-2xl py-3 text-sm text-center font-medium text-gray-700">
                চেক রেজিস্টার
              </button>
            </div>

            <button onClick={loadDaySummary}
              className="w-full text-center text-xs text-gray-400 py-2">🔄 পুনরায় লোড করুন</button>
          </div>
        )}

      </div>
    </div>
    </MobileLayout>
  )

  // ── Shared suggestion card renderer ───────────────────────────────────────
  function renderSuggestionList(list: Suggestion[]) {
    if (suggestState === 'loading') {
      return (
        <div className="text-center py-10">
          <div className="w-7 h-7 border-4 border-green-700 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-gray-400">পরামর্শ তৈরি হচ্ছে...</p>
        </div>
      )
    }
    if (suggestState === 'error') {
      return (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-center">
          <p className="text-sm text-red-700 mb-2">⚠️ পরামর্শ লোড করতে সমস্যা হয়েছে</p>
          <p className="text-xs text-red-500 mb-3">{suggestError}</p>
          <button onClick={loadSuggestions} className="bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-medium">আবার চেষ্টা করুন</button>
        </div>
      )
    }
    if (list.length === 0 && suggestState === 'loaded') {
      return (
        <div className="text-center py-8 text-gray-400">
          <p className="text-sm">এই বিভাগে কোনো পরামর্শ নেই।</p>
          <button onClick={loadSuggestions}
            className="mt-3 text-green-700 text-xs font-medium border border-green-200 px-3 py-1.5 rounded-xl">🔄 পুনরায় লোড করুন</button>
        </div>
      )
    }
    return (
      <>
        {list.map(s => (
          <div key={s.party_id} className={`bg-white rounded-2xl border shadow-sm p-4 ${
            s.layer === 'event' ? 'border-orange-100' : s.layer === 'relationship' ? 'border-blue-100' : 'border-gray-100'
          }`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-900 text-sm">{s.party_name}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${PRIORITY_BADGE[s.priority]}`}>
                    {PRIORITY_LABEL[s.priority]}
                  </span>
                  {s.already_planned && (
                    <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">✓ পরিকল্পিত</span>
                  )}
                </div>
                {s.market_area && <p className="text-xs text-gray-500 mt-0.5">{s.market_area}</p>}
                {s.expected_collection > 0 && (
                  <p className="text-xs text-gray-500 mt-0.5">
                    প্রত্যাশিত: <span className="font-semibold text-green-700">{fmt(s.expected_collection)}</span>
                  </p>
                )}
                {/* Auto-detect: show if already collected today */}
                {collectionsToday.has(s.party_id) && (
                  <p className="text-xs text-green-600 mt-0.5 font-medium">
                    ✅ আজকের পেমেন্ট পাওয়া গেছে: {fmt(collectionsToday.get(s.party_id)!)}
                  </p>
                )}
                <div className="mt-2 space-y-0.5">
                  {s.reasons.map((r, i) => (
                    <p key={i} className="text-xs text-gray-600">• {r}</p>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5 flex-shrink-0">
                {s.party_phone && (
                  <a href={`tel:${s.party_phone}`}
                    className="w-9 h-9 bg-green-50 rounded-full flex items-center justify-center text-green-700 text-sm">📞</a>
                )}
                <button onClick={() => navigate(`/ledger/customer/${s.party_id}`)}
                  className="w-9 h-9 bg-blue-50 rounded-full flex items-center justify-center text-blue-700 text-sm">📊</button>
                {!s.already_planned && (
                  <button onClick={() => addSuggestion(s)}
                    className="w-9 h-9 bg-green-700 rounded-full flex items-center justify-center text-white text-sm font-bold">+</button>
                )}
              </div>
            </div>
          </div>
        ))}
        <button onClick={loadSuggestions}
          className="w-full text-center text-xs text-gray-400 py-2">🔄 পুনরায় লোড করুন</button>
      </>
    )
  }
}
