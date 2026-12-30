/**
 * CustomerDiary — দোকানের ব্যবসায়িক ডায়েরি
 *
 * Chronological business diary for a customer/shop.
 * Shows financial events (transactions) and CRM notes (customer_notes table).
 * Never duplicates financial postings. Read-only financial view.
 */

import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'
import { useOnlineContext } from '../../contexts/OnlineContext'

// ── Types ─────────────────────────────────────────────────────────────────────

type DiaryEventType =
  | 'sale' | 'pending_sale' | 'collection' | 'discount' | 'return'
  | 'opening_balance' | 'note_general' | 'note_meeting' | 'note_complaint'
  | 'note_complaint_resolved' | 'note_preference' | 'note_request'
  | 'note_feedback' | 'note_voice_draft'

interface DiaryEvent {
  id:        string
  date:      string
  time?:     string
  eventType: DiaryEventType
  title:     string
  amount?:   number
  qty?:      number
  note?:     string
  txnNo?:    string
  isPrivate? : boolean
  source:    'transaction' | 'crm_note'
}

const EVENT_CONFIG: Record<DiaryEventType, { icon: string; color: string; bg: string; label: string }> = {
  sale:                   { icon: '🛒', color: 'text-blue-700',   bg: 'bg-blue-50',   label: 'বিক্রয়' },
  pending_sale:           { icon: '⏳', color: 'text-yellow-700', bg: 'bg-yellow-50', label: 'পেন্ডিং রেট' },
  collection:             { icon: '💵', color: 'text-green-700',  bg: 'bg-green-50',  label: 'আদায়' },
  discount:               { icon: '🏷️', color: 'text-purple-700', bg: 'bg-purple-50', label: 'ছাড়' },
  return:                 { icon: '↩️', color: 'text-orange-700', bg: 'bg-orange-50', label: 'ফেরত' },
  opening_balance:        { icon: '📂', color: 'text-gray-600',   bg: 'bg-gray-50',   label: 'প্রারম্ভিক' },
  note_general:           { icon: '📝', color: 'text-gray-700',   bg: 'bg-gray-50',   label: 'নোট' },
  note_meeting:           { icon: '🤝', color: 'text-teal-700',   bg: 'bg-teal-50',   label: 'মিটিং' },
  note_complaint:         { icon: '😤', color: 'text-red-700',    bg: 'bg-red-50',    label: 'অভিযোগ' },
  note_complaint_resolved:{ icon: '✅', color: 'text-green-700',  bg: 'bg-green-50',  label: 'অভিযোগ সমাধান' },
  note_preference:        { icon: '⭐', color: 'text-amber-700',  bg: 'bg-amber-50',  label: 'পছন্দ' },
  note_request:           { icon: '📋', color: 'text-blue-600',   bg: 'bg-blue-50',   label: 'অনুরোধ' },
  note_feedback:          { icon: '💬', color: 'text-indigo-700', bg: 'bg-indigo-50', label: 'মতামত' },
  note_voice_draft:       { icon: '🎙️', color: 'text-pink-700',  bg: 'bg-pink-50',   label: 'ভয়েস ড্রাফট' },
}

type FilterType = 'all' | 'financial' | 'notes' | 'complaints'

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short', year: 'numeric'
  })
}

// ── Component ─────────────────────────────────────────────────────────────────

interface CustomerDiaryProps {
  partyId: string
}

export default function CustomerDiary({ partyId }: CustomerDiaryProps) {
  const { isOnline } = useOnlineContext()
  const [events,  setEvents]  = useState<DiaryEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [filter,  setFilter]  = useState<FilterType>('all')
  const [order,   setOrder]   = useState<'newest' | 'oldest'>('newest')
  const [page,    setPage]    = useState(0)

  const PAGE_SIZE = 30

  useEffect(() => {
    if (!partyId) return
    loadDiary()
  }, [partyId])

  async function loadDiary() {
    setLoading(true)
    const events: DiaryEvent[] = []

    // ── Load transactions ────────────────────────────────────────────────────
    const { data: txns } = await supabase
      .from('transactions')
      .select('id, txn_no, entry_date, entry_type, amount_input, qty_out_kg, qty_in_kg, rate_status, description, rate, discount, product_id, products(name, size, type)')
      .eq('party_id', partyId)
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })
      .limit(200)

    for (const t of txns ?? []) {
      let eventType: DiaryEventType | null = null
      let amount: number | undefined
      let qty: number | undefined

      switch (t.entry_type) {
        case 'sale':
          eventType = t.rate_status === 'pending' ? 'pending_sale' : 'sale'
          amount = t.amount_input ?? undefined
          qty = t.qty_out_kg ?? undefined
          break
        case 'customer_collection':
        case 'cash_sale_collection':
        case 'customer_advance':
          eventType = 'collection'
          amount = t.amount_input ?? undefined
          break
        case 'sales_discount':
          eventType = 'discount'
          amount = t.amount_input ?? undefined
          break
        case 'sales_return':
          eventType = 'return'
          amount = t.amount_input ?? undefined
          qty = t.qty_in_kg ?? undefined
          break
        case 'opening_balance':
          eventType = 'opening_balance'
          amount = t.amount_input ?? undefined
          break
      }

      if (!eventType) continue

      const cfg = EVENT_CONFIG[eventType]
      const prod = t.products as { name?: string; size?: string; type?: string } | null
      const size = prod?.size
      const prodType = prod?.type   // e.g. 'gi_wire', 'black_wire', 'jhar_wire'

      // Human-readable wire type label for disambiguation
      const TYPE_SHORT: Record<string, string> = {
        gi_wire:          'GI',
        black_wire:       'BW',
        black_wire_pora:  'BW(পোড়া)',
        jhar_wire:        'ইলেক্ট্রো',
        scrap:            'স্ক্র্যাপ',
      }
      const typeLabel = prodType ? TYPE_SHORT[prodType] ?? prodType : null

      let title = cfg.label
      if (qty) {
        // Show: বিক্রয় — GI #16 · 1000 KG  or  বিক্রয় — ইলেক্ট্রো #16 · 1000 KG
        const parts: string[] = []
        if (typeLabel) parts.push(typeLabel)
        if (size) parts.push(`#${size}`)
        title += ` — ${parts.length ? parts.join(' ') + ' · ' : ''}${qty} KG`
      }
      if (t.rate_status === 'pending') title += ' (রেট বাকি)'

      events.push({
        id: t.id,
        date: t.entry_date,
        eventType,
        title,
        amount,
        qty,
        note: t.description ?? undefined,
        txnNo: t.txn_no ?? undefined,
        source: 'transaction',
      })
    }

    // ── Load CRM notes ───────────────────────────────────────────────────────
    const { data: notes } = await supabase
      .from('customer_notes')
      .select('id, note_type, content, is_private, created_at, related_visit_id')
      .eq('party_id', partyId)
      .order('created_at', { ascending: false })
      .limit(100)

    for (const n of notes ?? []) {
      const typeKey = `note_${n.note_type}` as DiaryEventType
      const eventType = EVENT_CONFIG[typeKey] ? typeKey : 'note_general'

      events.push({
        id: n.id,
        date: n.created_at.split('T')[0],
        time: n.created_at.split('T')[1]?.slice(0, 5),
        eventType,
        title: EVENT_CONFIG[eventType].label,
        note: n.content,
        isPrivate: n.is_private,
        source: 'crm_note',
      })
    }

    // Sort by date desc
    events.sort((a, b) => {
      const da = `${a.date}${a.time ?? ''}`, db = `${b.date}${b.time ?? ''}`
      return db.localeCompare(da)
    })

    setEvents(events)
    setLoading(false)
  }

  const filtered = events.filter(e => {
    if (filter === 'financial') return e.source === 'transaction'
    if (filter === 'notes')     return e.source === 'crm_note'
    if (filter === 'complaints')return e.eventType === 'note_complaint' || e.eventType === 'note_complaint_resolved'
    return true
  })

  const sorted = order === 'oldest' ? [...filtered].reverse() : filtered
  const paged  = sorted.slice(0, (page + 1) * PAGE_SIZE)
  const hasMore = sorted.length > paged.length

  if (loading) {
    return (
      <div className="py-12 text-center">
        <div className="w-7 h-7 border-3 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        <div className="text-gray-400 text-xs">ডায়েরি লোড হচ্ছে…</div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* ── Filter bar ──────────────────────────────────────────────── */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {([
          { k: 'all',        l: 'সব' },
          { k: 'financial',  l: '💰 আর্থিক' },
          { k: 'notes',      l: '📝 নোট' },
          { k: 'complaints', l: '😤 অভিযোগ' },
        ] as { k: FilterType; l: string }[]).map(({ k, l }) => (
          <button
            key={k}
            onClick={() => { setFilter(k); setPage(0) }}
            className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-all ${
              filter === k ? 'bg-green-600 text-white font-medium' : 'bg-white text-gray-500 border border-gray-200'
            }`}
          >
            {l}
          </button>
        ))}
        <button
          onClick={() => setOrder(o => o === 'newest' ? 'oldest' : 'newest')}
          className="ml-auto px-3 py-1.5 rounded-full text-xs bg-white text-gray-500 border border-gray-200 whitespace-nowrap"
        >
          {order === 'newest' ? '↓ নতুন আগে' : '↑ পুরনো আগে'}
        </button>
      </div>

      {/* ── Summary strip ───────────────────────────────────────────── */}
      <div className="text-xs text-gray-400 px-1">
        {filtered.length}টি ইভেন্ট
        {events.length > 0 && (
          <> · প্রথম: {formatDate(events[events.length - 1]?.date)} · সর্বশেষ: {formatDate(events[0]?.date)}</>
        )}
      </div>

      {/* ── Timeline ────────────────────────────────────────────────── */}
      <div className="relative">
        {/* Vertical line */}
        <div className="absolute left-5 top-0 bottom-0 w-0.5 bg-gray-100" />

        <div className="space-y-2">
          {paged.map((e, i) => {
            const cfg = EVENT_CONFIG[e.eventType]
            const showDate = i === 0 || paged[i - 1].date !== e.date

            return (
              <div key={e.id}>
                {showDate && (
                  <div className="flex items-center gap-2 py-1 ml-10">
                    <span className="text-xs font-medium text-gray-400">{formatDate(e.date)}</span>
                    <div className="flex-1 h-px bg-gray-100" />
                  </div>
                )}

                <div className="flex items-start gap-3">
                  {/* Icon dot */}
                  <div className={`w-10 h-10 flex-shrink-0 rounded-full flex items-center justify-center text-base z-10 ${cfg.bg} border-2 border-white shadow-sm`}>
                    {cfg.icon}
                  </div>

                  {/* Content */}
                  <div className={`flex-1 min-w-0 rounded-xl border p-3 ${cfg.bg}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className={`text-xs font-semibold ${cfg.color}`}>
                          {e.title}
                          {e.isPrivate && <span className="ml-1 text-gray-400">(ব্যক্তিগত)</span>}
                        </div>
                        {e.note && (
                          <div className="text-xs text-gray-600 mt-0.5 line-clamp-2">{e.note}</div>
                        )}
                        {e.txnNo && (
                          <div className="text-xs text-gray-400 mt-0.5 font-mono">{e.txnNo}</div>
                        )}
                      </div>
                      {e.amount !== undefined && (
                        <div className={`text-sm font-bold flex-shrink-0 ${cfg.color}`}>
                          ৳{formatBDT(e.amount)}
                        </div>
                      )}
                    </div>
                    {e.time && (
                      <div className="text-xs text-gray-400 mt-1">{e.time}</div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Load more ───────────────────────────────────────────────── */}
      {hasMore && (
        <button
          onClick={() => setPage(p => p + 1)}
          className="w-full text-xs text-green-600 py-2 border border-green-200 rounded-xl bg-green-50"
        >
          আরও {Math.min(PAGE_SIZE, sorted.length - paged.length)}টি দেখুন
        </button>
      )}

      {filtered.length === 0 && (
        <div className="text-center py-8">
          <div className="text-3xl mb-2">📔</div>
          <div className="text-gray-400 text-sm">কোনো ইভেন্ট পাওয়া যায়নি</div>
        </div>
      )}

      {/* Offline notice */}
      {!isOnline && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
          অফলাইনে দেখা যাচ্ছে। সর্বশেষ সিঙ্ক হওয়া তথ্য।
        </div>
      )}
    </div>
  )
}
