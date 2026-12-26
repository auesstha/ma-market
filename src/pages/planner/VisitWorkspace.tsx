/**
 * VisitWorkspace — Unified Shop Visit Workspace
 * Shows all context for a planned visit and allows recording outcomes.
 * Quick actions open existing transaction forms — no separate financial engine.
 * CRM: customer_notes + customer_commitments (migration 014)
 */
import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

function fmt(n: number) { return '৳' + Math.round(n).toLocaleString('en-IN') }
function todayDhaka() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }
function daysAgo(dateStr: string | null): number | null {
  if (!dateStr) return null
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000)
}

const PURPOSE_LABELS: Record<string,string> = {
  cash_collection:'নগদ সংগ্রহ', cheque_collection:'চেক গ্রহণ',
  cheque_cashing:'চেক ভাঙানো', returned_cheque:'ফেরত চেক উদ্ধার',
  product_delivery:'পণ্য ডেলিভারি', new_sale:'নতুন বিক্রয়',
  rate_finalization:'রেট চূড়ান্ত', order_collection:'অর্ডার সংগ্রহ',
  product_return:'পণ্য ফেরত', balance_confirmation:'ব্যালেন্স নিশ্চিত',
  meeting:'ব্যবসায়িক মিটিং', follow_up:'ফলো-আপ', general:'সাধারণ',
}

const OUTCOMES = [
  { value: 'payment_received',      label: 'পূর্ণ পেমেন্ট পেয়েছি',      icon: '✅' },
  { value: 'partial_payment',        label: 'আংশিক পেমেন্ট',              icon: '🔶' },
  { value: 'cheque_received',        label: 'চেক পেয়েছি',                 icon: '📄' },
  { value: 'cheque_cashed',          label: 'চেক ভাঙানো সফল',             icon: '🏦' },
  { value: 'cheque_cashing_failed',  label: 'চেক ভাঙানো ব্যর্থ',          icon: '❌' },
  { value: 'returned_cheque_recovery','label':'ফেরত চেক উদ্ধার',          icon: '💸' },
  { value: 'products_delivered',     label: 'পণ্য ডেলিভারি দিয়েছি',      icon: '📦' },
  { value: 'order_received',         label: 'নতুন অর্ডার পেয়েছি',        icon: '🛒' },
  { value: 'rates_finalized',        label: 'রেট চূড়ান্ত করেছি',         icon: '📋' },
  { value: 'payment_promised',       label: 'পেমেন্টের প্রতিশ্রুতি',      icon: '🤝' },
  { value: 'shop_closed',            label: 'দোকান বন্ধ',                 icon: '🔒' },
  { value: 'unavailable',            label: 'মালিক অনুপস্থিত',            icon: '👤' },
  { value: 'payment_refused',        label: 'পেমেন্ট দিতে অস্বীকার',      icon: '🚫' },
  { value: 'balance_disputed',       label: 'ব্যালেন্স বিতর্কিত',         icon: '⚠️' },
  { value: 'meeting_done',           label: 'মিটিং সম্পন্ন',              icon: '🤝' },
  { value: 'no_activity',            label: 'কোনো আর্থিক কার্যক্রম নেই',  icon: '➖' },
  { value: 'follow_up_required',     label: 'ফলো-আপ প্রয়োজন',           icon: '🔁' },
]

const NOTE_TYPE_LABELS: Record<string, string> = {
  meeting: '🗣️ মিটিং', feedback: '💬 মতামত', complaint: '😤 অভিযোগ',
  complaint_resolved: '✅ সমাধান', request: '🙋 অনুরোধ',
  preference: '⭐ পছন্দ', general: '📝 সাধারণ', voice_draft: '🎤 ভয়েস',
}

const COMMIT_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  pending:     { label: 'বাকি',      cls: 'bg-yellow-100 text-yellow-700' },
  partial:     { label: 'আংশিক',    cls: 'bg-orange-100 text-orange-700' },
  completed:   { label: 'সম্পন্ন',   cls: 'bg-green-100 text-green-700' },
  overdue:     { label: 'বিলম্বিত', cls: 'bg-red-100 text-red-700' },
  cancelled:   { label: 'বাতিল',    cls: 'bg-gray-100 text-gray-500' },
  rescheduled: { label: 'পুনর্নির্ধারণ', cls: 'bg-purple-100 text-purple-700' },
}

interface Visit {
  id: string; plan_id: string; party_id: string; party_name: string
  party_phone: string | null; party_address: string | null
  sequence_no: number; purposes: string[]; priority: string
  expected_collection: number; status: string
  visit_outcome: string | null; visit_notes: string | null
  next_followup_date: string | null; completed_at: string | null
  plan_date: string
}

interface CustomerSummary {
  balance: number; advance: number; last_sale: string | null
  last_collection: string | null; pending_cheque_total: number
  bounced_cheque_total: number; pending_rate_count: number
}

interface CustomerNote {
  id: string; note_type: string; content: string; is_private: boolean
  created_at: string; created_by: string
}

interface CustomerCommitment {
  id: string; direction: string; description: string
  due_date: string | null; status: string; completion_note: string | null
  created_at: string
}

export default function VisitWorkspace() {
  const { visitId } = useParams<{ visitId: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [visit, setVisit]     = useState<Visit | null>(null)
  const [summary, setSummary] = useState<CustomerSummary | null>(null)
  const [promises, setPromises] = useState<any[]>([])
  const [pendingCheques, setPendingCheques] = useState<any[]>([])
  const [bouncedCheques, setBouncedCheques] = useState<any[]>([])
  const [pendingRates, setPendingRates] = useState<any[]>([])
  const [notes, setNotes] = useState<CustomerNote[]>([])
  const [commitments, setCommitments] = useState<CustomerCommitment[]>([])
  const [loading, setLoading]  = useState(true)

  // Outcome recording
  const [outcome, setOutcome]   = useState<string>('')
  const [visitNotes, setVisitNotes] = useState('')
  const [followupDate, setFollowupDate] = useState('')
  const [savingOutcome, setSavingOutcome] = useState(false)
  const [showOutcomeForm, setShowOutcomeForm] = useState(false)

  // Promise recording
  const [showPromiseForm, setShowPromiseForm] = useState(false)
  const [promiseAmount, setPromiseAmount] = useState('')
  const [promiseDate, setPromiseDate]     = useState('')
  const [promiseMethod, setPromiseMethod] = useState('cash')
  const [promiseNote, setPromiseNote]     = useState('')
  const [savingPromise, setSavingPromise] = useState(false)

  // CRM — Notes
  const [showNoteForm, setShowNoteForm] = useState(false)
  const [noteType, setNoteType] = useState<string>('meeting')
  const [noteContent, setNoteContent] = useState('')
  const [notePrivate, setNotePrivate] = useState(false)
  const [savingNote, setSavingNote] = useState(false)

  // CRM — Commitments
  const [showCommitForm, setShowCommitForm] = useState(false)
  const [commitDirection, setCommitDirection] = useState<'customer_to_us' | 'us_to_customer'>('customer_to_us')
  const [commitDesc, setCommitDesc] = useState('')
  const [commitDue, setCommitDue] = useState('')
  const [savingCommit, setSavingCommit] = useState(false)

  // Active CRM commitments only (pending + partial)
  const activeCommitments = commitments.filter(c => ['pending','partial','overdue'].includes(c.status))

  useEffect(() => {
    if (!visitId) return
    loadVisit()
  }, [visitId])

  async function loadVisit() {
    setLoading(true)
    try {
      const { data: v } = await supabase
        .from('plan_visits')
        .select('*,party:parties(name,phone,address),plan:market_visit_plans(plan_date)')
        .eq('id', visitId!)
        .single()

      if (!v) { navigate(-1); return }
      const vv = v as any
      const visitData: Visit = {
        ...vv,
        party_name: vv.party?.name ?? '—',
        party_phone: vv.party?.phone ?? null,
        party_address: vv.party?.address ?? null,
        plan_date: vv.plan?.plan_date ?? todayDhaka(),
      }
      setVisit(visitData)
      setOutcome(vv.visit_outcome ?? '')
      setVisitNotes(vv.visit_notes ?? '')
      setFollowupDate(vv.next_followup_date ?? '')

      await loadCustomerContext(vv.party_id)
    } finally {
      setLoading(false)
    }
  }

  async function loadCustomerContext(partyId: string) {
    const [
      { data: txns },
      { data: cheques },
      { data: rates },
      { data: promisesData },
      { data: notesData },
      { data: commitmentsData },
    ] = await Promise.all([
      supabase.from('transactions')
        .select('entry_type,amount_input,qty_out_kg,rate,entry_date,is_deleted')
        .eq('party_id', partyId)
        .is('is_deleted', false)
        .order('entry_date', { ascending: false })
        .limit(100),
      supabase.from('cheques')
        .select('id,amount,cheque_date,cheque_no,bank_name,status')
        .eq('party_id', partyId)
        .is('is_deleted', false)
        .in('status', ['received','bounced']),
      supabase.from('transactions')
        .select('id,txn_no,entry_date,qty_out_kg,rate,amount_input')
        .eq('party_id', partyId)
        .eq('entry_type', 'sale')
        .eq('rate_status', 'pending')
        .is('is_deleted', false),
      supabase.from('payment_promises')
        .select('id,promised_date,promised_amount,payment_method,status,notes')
        .eq('party_id', partyId)
        .in('status', ['pending','partial'])
        .order('promised_date'),
      supabase.from('customer_notes')
        .select('id,note_type,content,is_private,created_at,created_by')
        .eq('party_id', partyId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase.from('customer_commitments')
        .select('id,direction,description,due_date,status,completion_note,created_at')
        .eq('party_id', partyId)
        .order('due_date', { ascending: true, nullsFirst: false })
        .limit(20),
    ])

    // Compute balance from transactions
    let balance = 0, advance = 0
    let lastSale: string | null = null, lastCollection: string | null = null
    for (const t of (txns ?? []) as any[]) {
      const amt = Number(t.amount_input ?? (Number(t.qty_out_kg ?? 0) * Number(t.rate ?? 0)))
      if (['sale'].includes(t.entry_type)) { balance += amt; if (!lastSale) lastSale = t.entry_date }
      if (['customer_collection','customer_advance'].includes(t.entry_type)) { balance -= amt; if (!lastCollection) lastCollection = t.entry_date }
      if (['sales_return','sales_discount'].includes(t.entry_type)) balance -= amt
      if (t.entry_type === 'customer_advance') advance += amt
    }

    const chequeList = (cheques ?? []) as any[]
    const pendingChequeTotal  = chequeList.filter(c => c.status === 'received').reduce((s,c) => s + Number(c.amount), 0)
    const bouncedChequeTotal  = chequeList.filter(c => c.status === 'bounced').reduce((s,c) => s + Number(c.amount), 0)

    setSummary({ balance, advance, last_sale: lastSale, last_collection: lastCollection, pending_cheque_total: pendingChequeTotal, bounced_cheque_total: bouncedChequeTotal, pending_rate_count: (rates ?? []).length })
    setPendingCheques(chequeList.filter(c => c.status === 'received'))
    setBouncedCheques(chequeList.filter(c => c.status === 'bounced'))
    setPendingRates((rates ?? []) as any[])
    setPromises((promisesData ?? []) as any[])
    setNotes((notesData ?? []) as CustomerNote[])
    setCommitments((commitmentsData ?? []) as CustomerCommitment[])
  }

  async function saveOutcome() {
    if (!visit || !profile || !outcome) return
    setSavingOutcome(true)
    try {
      const isComplete = !['shop_closed','unavailable','payment_refused','balance_disputed','follow_up_required'].includes(outcome)
      await supabase.from('plan_visits').update({
        visit_outcome: outcome,
        visit_notes: visitNotes || null,
        next_followup_date: followupDate || null,
        status: isComplete ? 'completed' : (followupDate ? 'rescheduled' : 'skipped'),
        completed_at: isComplete ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq('id', visit.id)
      await loadVisit()
      setShowOutcomeForm(false)
    } finally {
      setSavingOutcome(false)
    }
  }

  async function savePromise() {
    if (!visit || !profile || !promiseAmount || !promiseDate) return
    setSavingPromise(true)
    try {
      await supabase.from('payment_promises').insert({
        party_id: visit.party_id,
        promised_date: promiseDate,
        promised_amount: parseFloat(promiseAmount),
        payment_method: promiseMethod,
        related_visit_id: visit.id,
        notes: promiseNote || null,
        created_by: profile.id,
      })
      setShowPromiseForm(false)
      setPromiseAmount(''); setPromiseDate(''); setPromiseNote('')
      await loadCustomerContext(visit.party_id)
    } finally {
      setSavingPromise(false)
    }
  }

  async function saveNote() {
    if (!visit || !profile || !noteContent.trim()) return
    setSavingNote(true)
    try {
      await supabase.from('customer_notes').insert({
        party_id: visit.party_id,
        note_type: noteType,
        content: noteContent.trim(),
        is_private: notePrivate,
        related_visit_id: visit.id,
        created_by: profile.id,
      })
      setShowNoteForm(false)
      setNoteContent(''); setNoteType('meeting'); setNotePrivate(false)
      await loadCustomerContext(visit.party_id)
    } finally {
      setSavingNote(false)
    }
  }

  async function saveCommitment() {
    if (!visit || !profile || !commitDesc.trim()) return
    setSavingCommit(true)
    try {
      await supabase.from('customer_commitments').insert({
        party_id: visit.party_id,
        direction: commitDirection,
        description: commitDesc.trim(),
        due_date: commitDue || null,
        related_visit_id: visit.id,
        created_by: profile.id,
      })
      setShowCommitForm(false)
      setCommitDesc(''); setCommitDue('')
      await loadCustomerContext(visit.party_id)
    } finally {
      setSavingCommit(false)
    }
  }

  async function markCommitmentDone(id: string) {
    await supabase.from('customer_commitments').update({
      status: 'completed',
      completed_at: new Date().toISOString(),
    }).eq('id', id)
    await loadCustomerContext(visit!.party_id)
  }

  async function reschedule() {
    if (!visit || !followupDate) return
    await supabase.from('plan_visits').update({
      status: 'rescheduled',
      rescheduled_to_date: followupDate,
      visit_notes: visitNotes || null,
    }).eq('id', visit.id)
    navigate(-1)
  }

  async function skipVisit() {
    if (!visit) return
    await supabase.from('plan_visits').update({ status: 'skipped' }).eq('id', visit.id)
    navigate(-1)
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center"><div className="w-8 h-8 border-4 border-green-700 border-t-transparent rounded-full animate-spin" /></div>
  if (!visit) return null

  const isCompleted = visit.status === 'completed'
  const partyId = visit.party_id
  const myId = profile?.id

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50 pb-32">
      {/* Header */}
      <div className="bg-gradient-to-r from-green-700 to-emerald-600 px-4 pt-10 pb-5 text-white">
        <button onClick={() => navigate(-1)} className="text-green-200 text-sm mb-2">← পরিকল্পনায় ফিরুন</button>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold">{visit.party_name}</h1>
            {visit.party_address && <p className="text-green-100 text-xs mt-0.5">{visit.party_address}</p>}
          </div>
          {visit.party_phone && (
            <a href={`tel:${visit.party_phone}`} className="bg-white/20 w-12 h-12 rounded-full flex items-center justify-center text-xl">📞</a>
          )}
        </div>
        {visit.party_phone && <p className="text-green-100 text-sm mt-1">{visit.party_phone}</p>}

        {/* Purposes */}
        <div className="flex flex-wrap gap-1.5 mt-3">
          {visit.purposes.map(p => (
            <span key={p} className="bg-white/20 text-white text-xs px-2.5 py-1 rounded-full">{PURPOSE_LABELS[p] ?? p}</span>
          ))}
        </div>
      </div>

      <div className="px-4 pt-4 space-y-4">
        {/* Financial summary */}
        {summary && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <p className="text-xs font-semibold text-gray-500 mb-3">আর্থিক অবস্থা</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-red-50 rounded-xl p-3 text-center">
                <div className="font-bold text-red-700 text-lg">{fmt(Math.max(0, summary.balance))}</div>
                <div className="text-xs text-gray-500">বকেয়া</div>
              </div>
              <div className="bg-green-50 rounded-xl p-3 text-center">
                <div className="font-bold text-green-700 text-lg">{fmt(summary.advance)}</div>
                <div className="text-xs text-gray-500">অগ্রিম</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2 text-center text-xs">
              <div className="bg-gray-50 rounded-xl p-2">
                <div className="font-semibold">{fmt(summary.pending_cheque_total)}</div>
                <div className="text-gray-500">চেক চলমান</div>
              </div>
              <div className="bg-gray-50 rounded-xl p-2">
                <div className="font-semibold text-orange-600">{fmt(summary.bounced_cheque_total)}</div>
                <div className="text-gray-500">ফেরত চেক</div>
              </div>
              <div className="bg-gray-50 rounded-xl p-2">
                <div className="font-semibold">{summary.pending_rate_count}</div>
                <div className="text-gray-500">রেট বাকি</div>
              </div>
            </div>
            <div className="flex justify-between text-xs text-gray-400 mt-2 px-1">
              {summary.last_sale && <span>শেষ বিক্রয়: {summary.last_sale}</span>}
              {summary.last_collection && <span>শেষ সংগ্রহ: {summary.last_collection}</span>}
            </div>
          </div>
        )}

        {/* Active Commitments (CRM) */}
        {activeCommitments.length > 0 && (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-purple-800 mb-2">📌 সক্রিয় প্রতিশ্রুতি / কমিটমেন্ট</p>
            <div className="space-y-2">
              {activeCommitments.map(c => {
                const st = COMMIT_STATUS_LABELS[c.status] ?? { label: c.status, cls: 'bg-gray-100 text-gray-600' }
                const overdue = c.due_date && daysAgo(c.due_date) !== null && daysAgo(c.due_date)! > 0 && c.status !== 'completed'
                return (
                  <div key={c.id} className="flex items-start gap-2">
                    <div className="flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-xs text-purple-500">{c.direction === 'customer_to_us' ? '👤→আমরা' : 'আমরা→👤'}</span>
                        <span className={`text-xs px-1.5 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                        {overdue && <span className="text-xs text-red-600 font-semibold">বিলম্বিত</span>}
                      </div>
                      <p className="text-sm text-gray-800">{c.description}</p>
                      {c.due_date && <p className="text-xs text-gray-400">{c.due_date}</p>}
                    </div>
                    {c.status !== 'completed' && (
                      <button onClick={() => markCommitmentDone(c.id)}
                        className="mt-1 bg-green-100 text-green-700 text-xs px-2 py-1 rounded-lg font-medium shrink-0">
                        সম্পন্ন
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Payment Promises */}
        {promises.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-amber-800 mb-2">🤝 সক্রিয় পেমেন্ট প্রতিশ্রুতি</p>
            {promises.map(p => (
              <div key={p.id} className="flex justify-between text-sm">
                <span className="text-amber-900">{p.promised_date}</span>
                <span className="font-semibold text-amber-800">{fmt(Number(p.promised_amount))}</span>
                <span className="text-xs text-amber-600">{p.payment_method}</span>
              </div>
            ))}
          </div>
        )}

        {/* Pending cheques */}
        {pendingCheques.length > 0 && (
          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
            <p className="text-xs font-semibold text-blue-800 mb-2">🏦 চলমান চেক ({pendingCheques.length}টি)</p>
            {pendingCheques.slice(0,3).map(c => (
              <div key={c.id} className="flex justify-between text-xs text-blue-800 mb-1">
                <span>{c.cheque_no} · {c.bank_name}</span>
                <span className="font-semibold">{fmt(Number(c.amount))} · {c.cheque_date}</span>
              </div>
            ))}
            <button onClick={() => navigate(`/cheques`)} className="text-xs text-blue-700 font-medium mt-1">সব দেখুন →</button>
          </div>
        )}

        {/* Bounced cheques */}
        {bouncedCheques.length > 0 && (
          <div className="bg-red-50 border border-red-100 rounded-2xl p-4">
            <p className="text-xs font-semibold text-red-700 mb-2">⚠️ ফেরত চেক ({bouncedCheques.length}টি)</p>
            {bouncedCheques.map(c => (
              <div key={c.id} className="flex justify-between text-xs text-red-700 mb-1">
                <span>{c.cheque_no}</span>
                <span className="font-semibold">{fmt(Number(c.amount))}</span>
              </div>
            ))}
          </div>
        )}

        {/* Pending rates */}
        {pendingRates.length > 0 && (
          <div className="bg-yellow-50 border border-yellow-100 rounded-2xl p-4">
            <p className="text-xs font-semibold text-yellow-800 mb-2">📋 রেট বাকি ({pendingRates.length}টি ইনভয়েস)</p>
            {pendingRates.slice(0,3).map(r => (
              <div key={r.id} className="flex justify-between text-xs text-yellow-800 mb-1">
                <span>{r.txn_no} · {r.entry_date}</span>
                <span>{r.qty_out_kg} কেজি</span>
              </div>
            ))}
            <button onClick={() => navigate('/stock/pending-rates')} className="text-xs text-yellow-700 font-medium mt-1">সব দেখুন →</button>
          </div>
        )}

        {/* Recent Notes (CRM) */}
        {notes.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <p className="text-xs font-semibold text-gray-500 mb-3">📝 সাম্প্রতিক নোট</p>
            <div className="space-y-3">
              {notes.slice(0, 4).map(n => (
                <div key={n.id} className="border-l-2 border-green-200 pl-3">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs text-gray-500">{NOTE_TYPE_LABELS[n.note_type] ?? n.note_type}</span>
                    {n.is_private && n.created_by === myId && (
                      <span className="text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">🔒 ব্যক্তিগত</span>
                    )}
                    <span className="text-xs text-gray-400 ml-auto">{n.created_at.slice(0,10)}</span>
                  </div>
                  <p className="text-sm text-gray-800 leading-snug">{n.content}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Actions */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <p className="text-xs font-semibold text-gray-500 mb-3">দ্রুত কার্যক্রম</p>
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: '💵 নগদ সংগ্রহ',     path: `/entry/cashbook?type=customer_collection&party=${partyId}` },
              { label: '🛒 নতুন বিক্রয়',   path: `/entry/sales?party=${partyId}` },
              { label: '📄 চেক গ্রহণ',      path: `/cheques/receive?party=${partyId}` },
              { label: '📋 রেট চূড়ান্ত',   path: `/stock/pending-rates` },
              { label: '🛍️ অর্ডার নিন',    path: `/orders/new?party=${partyId}` },
              { label: '📊 লেজার দেখুন',    path: `/ledger/customer/${partyId}` },
            ].map(a => (
              <button key={a.path} onClick={() => navigate(a.path)}
                className="bg-gray-50 border border-gray-100 rounded-xl py-3 text-sm font-medium text-gray-700 hover:bg-green-50 hover:border-green-200 transition text-center">
                {a.label}
              </button>
            ))}
          </div>
        </div>

        {/* CRM — Add Note */}
        <button onClick={() => setShowNoteForm(!showNoteForm)}
          className="w-full border border-dashed border-green-300 text-green-700 rounded-2xl py-3 text-sm font-medium">
          📝 মিটিং নোট যোগ করুন
        </button>

        {showNoteForm && (
          <div className="bg-white rounded-2xl border border-green-200 p-4 space-y-3">
            <p className="text-sm font-semibold text-gray-700">নোটের ধরন</p>
            <div className="grid grid-cols-3 gap-1.5">
              {Object.entries(NOTE_TYPE_LABELS).filter(([k]) => k !== 'voice_draft').map(([k, l]) => (
                <button key={k} onClick={() => setNoteType(k)}
                  className={`py-2 px-1 rounded-xl text-xs font-medium transition text-center ${noteType === k ? 'bg-green-700 text-white' : 'bg-gray-50 text-gray-600'}`}>
                  {l}
                </button>
              ))}
            </div>
            <textarea value={noteContent} onChange={e => setNoteContent(e.target.value)}
              placeholder="নোট লিখুন..." rows={4}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={notePrivate} onChange={e => setNotePrivate(e.target.checked)}
                className="w-4 h-4 rounded" />
              🔒 শুধু আমার জন্য (ব্যক্তিগত)
            </label>
            <div className="flex gap-2">
              <button onClick={() => setShowNoteForm(false)} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
              <button onClick={saveNote} disabled={!noteContent.trim() || savingNote}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                {savingNote ? 'সংরক্ষণ...' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        )}

        {/* CRM — Add Commitment */}
        <button onClick={() => setShowCommitForm(!showCommitForm)}
          className="w-full border border-dashed border-purple-300 text-purple-700 rounded-2xl py-3 text-sm font-medium">
          📌 প্রতিশ্রুতি / কমিটমেন্ট যোগ করুন
        </button>

        {showCommitForm && (
          <div className="bg-white rounded-2xl border border-purple-200 p-4 space-y-3">
            <p className="text-sm font-semibold text-gray-700">প্রতিশ্রুতির ধরন</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: 'customer_to_us', l: '👤 গ্রাহক আমাদের দেবে' },
                { v: 'us_to_customer', l: '🏭 আমরা গ্রাহককে দেব' },
              ].map(opt => (
                <button key={opt.v} onClick={() => setCommitDirection(opt.v as any)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-medium transition ${commitDirection === opt.v ? 'bg-purple-700 text-white' : 'bg-gray-50 text-gray-600'}`}>
                  {opt.l}
                </button>
              ))}
            </div>
            <textarea value={commitDesc} onChange={e => setCommitDesc(e.target.value)}
              placeholder="বিবরণ লিখুন..." rows={3}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div>
              <label className="text-xs text-gray-500 mb-1 block">নির্ধারিত তারিখ (ঐচ্ছিক)</label>
              <input type="date" value={commitDue} onChange={e => setCommitDue(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowCommitForm(false)} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
              <button onClick={saveCommitment} disabled={!commitDesc.trim() || savingCommit}
                className="flex-1 py-2.5 bg-purple-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                {savingCommit ? 'সংরক্ষণ...' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        )}

        {/* Payment Promise form */}
        <button onClick={() => setShowPromiseForm(!showPromiseForm)}
          className="w-full border border-dashed border-amber-300 text-amber-700 rounded-2xl py-3 text-sm font-medium">
          🤝 পেমেন্টের প্রতিশ্রুতি রেকর্ড করুন
        </button>

        {showPromiseForm && (
          <div className="bg-white rounded-2xl border border-amber-200 p-4 space-y-3">
            <input type="number" inputMode="numeric" value={promiseAmount} onChange={e => setPromiseAmount(e.target.value)}
              placeholder="প্রতিশ্রুতির পরিমাণ (টাকা)" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <input type="date" value={promiseDate} onChange={e => setPromiseDate(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <select value={promiseMethod} onChange={e => setPromiseMethod(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm">
              <option value="cash">নগদ</option><option value="cheque">চেক</option>
              <option value="bank_transfer">ব্যাংক</option><option value="mobile_banking">মোবাইল ব্যাংকিং</option>
            </select>
            <textarea value={promiseNote} onChange={e => setPromiseNote(e.target.value)}
              placeholder="নোট (ঐচ্ছিক)" rows={2} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button onClick={() => setShowPromiseForm(false)} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
              <button onClick={savePromise} disabled={!promiseAmount || !promiseDate || savingPromise}
                className="flex-1 py-2.5 bg-amber-600 text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                {savingPromise ? 'সংরক্ষণ...' : 'সংরক্ষণ'}
              </button>
            </div>
          </div>
        )}

        {/* Visit Outcome */}
        {!isCompleted && (
          <button onClick={() => setShowOutcomeForm(!showOutcomeForm)}
            className="w-full bg-green-700 text-white rounded-2xl py-3.5 text-sm font-bold">
            📝 ভিজিটের ফলাফল রেকর্ড করুন
          </button>
        )}

        {isCompleted && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-4 text-center">
            <p className="text-green-700 font-semibold">✅ ভিজিট সম্পন্ন</p>
            {visit.visit_outcome && <p className="text-sm text-green-600 mt-1">{OUTCOMES.find(o=>o.value===visit.visit_outcome)?.label}</p>}
            {visit.visit_notes && <p className="text-xs text-gray-500 mt-1">{visit.visit_notes}</p>}
          </div>
        )}

        {showOutcomeForm && (
          <div className="bg-white rounded-2xl border border-green-200 p-4 space-y-3">
            <p className="text-sm font-semibold text-gray-700">ভিজিটের ফলাফল</p>
            <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto">
              {OUTCOMES.map(o => (
                <button key={o.value} onClick={() => setOutcome(o.value)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition text-left ${outcome===o.value ? 'bg-green-700 text-white' : 'bg-gray-50 text-gray-700 hover:bg-green-50'}`}>
                  <span>{o.icon}</span><span>{o.label}</span>
                </button>
              ))}
            </div>
            <textarea value={visitNotes} onChange={e => setVisitNotes(e.target.value)}
              placeholder="ভিজিট নোট..." rows={3} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div>
              <label className="text-xs text-gray-500 mb-1 block">পরবর্তী ফলো-আপ তারিখ</label>
              <input type="date" value={followupDate} onChange={e => setFollowupDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowOutcomeForm(false)} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
              <button onClick={saveOutcome} disabled={!outcome || savingOutcome}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold disabled:opacity-50">
                {savingOutcome ? 'সংরক্ষণ...' : 'সম্পন্ন করুন'}
              </button>
            </div>
          </div>
        )}

        {/* Skip / Reschedule */}
        {!isCompleted && (
          <div className="flex gap-2">
            <button onClick={skipVisit} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">এড়িয়ে যান</button>
            <div className="flex-1 flex gap-1">
              <input type="date" value={followupDate} onChange={e => setFollowupDate(e.target.value)}
                className="flex-1 border border-gray-200 rounded-xl px-2 py-2 text-xs" />
              <button onClick={reschedule} disabled={!followupDate} className="bg-purple-100 text-purple-700 px-3 py-2 rounded-xl text-xs font-semibold disabled:opacity-40">পুনর্নির্ধারণ</button>
            </div>
          </div>
        )}
      </div>
    </div>
    </MobileLayout>
  )
}
