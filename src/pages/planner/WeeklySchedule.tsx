/**
 * WeeklySchedule — Recurring Market Visit Schedule
 * Assign markets/shops to specific days. Used to generate daily visit suggestions.
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

// Sat=0,Sun=1,Mon=2,Tue=3,Wed=4,Thu=5,Fri=6
const DAYS = [
  { dow: 0, label: 'শনিবার' },
  { dow: 1, label: 'রবিবার' },
  { dow: 2, label: 'সোমবার' },
  { dow: 3, label: 'মঙ্গলবার' },
  { dow: 4, label: 'বুধবার' },
  { dow: 5, label: 'বৃহস্পতিবার' },
  { dow: 6, label: 'শুক্রবার' },
]

interface ScheduleItem {
  id: string; day_of_week: number; market_area: string | null
  party_id: string | null; party_name: string | null
  priority: string; notes: string | null; is_active: boolean
}

interface Party { id: string; name: string; phone: string | null }

export default function WeeklySchedule() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [items, setItems]   = useState<ScheduleItem[]>([])
  const [parties, setParties] = useState<Party[]>([])
  const [loading, setLoading] = useState(true)
  const [activeDay, setActiveDay] = useState<number>((new Date().getDay() + 1) % 7)

  // Add form
  const [adding, setAdding]         = useState(false)
  const [addDow, setAddDow]         = useState<number>(activeDay)
  const [addMarket, setAddMarket]   = useState('')
  const [addParty, setAddParty]     = useState('')
  const [addPartyQ, setAddPartyQ]   = useState('')
  const [addPriority, setAddPriority] = useState('normal')
  const [addNotes, setAddNotes]     = useState('')
  const [saving, setSaving]         = useState(false)

  useEffect(() => { load() }, [profile])

  async function load() {
    if (!profile) return
    setLoading(true)
    const [{ data: sched }, { data: p }] = await Promise.all([
      supabase.from('weekly_schedule_items')
        .select('id,day_of_week,market_area,party_id,priority,notes,is_active,party:parties(name,phone)')
        .eq('operator_id', profile.id)
        .order('day_of_week').order('priority'),
      supabase.from('parties').select('id,name,phone').eq('type','customer').eq('status','active').order('name'),
    ])
    setItems((sched ?? []).map((s: any) => ({ ...s, party_name: s.party?.name ?? null })))
    setParties((p ?? []) as Party[])
    setLoading(false)
  }

  async function addItem() {
    if (!profile) return
    setSaving(true)
    try {
      await supabase.from('weekly_schedule_items').insert({
        operator_id: profile.id,
        day_of_week: addDow,
        market_area: addMarket || null,
        party_id:    addParty || null,
        priority:    addPriority,
        notes:       addNotes || null,
        created_by:  profile.id,
      })
      setAdding(false); setAddMarket(''); setAddParty(''); setAddPartyQ(''); setAddNotes('')
      load()
    } finally { setSaving(false) }
  }

  async function toggleActive(id: string, current: boolean) {
    await supabase.from('weekly_schedule_items').update({ is_active: !current }).eq('id', id)
    setItems(prev => prev.map(i => i.id === id ? { ...i, is_active: !current } : i))
  }

  async function deleteItem(id: string) {
    await supabase.from('weekly_schedule_items').delete().eq('id', id)
    setItems(prev => prev.filter(i => i.id !== id))
  }

  const dayItems = items.filter(i => i.day_of_week === activeDay)
  const PRIORITY_BADGE: Record<string,string> = { urgent:'bg-red-100 text-red-700', high:'bg-orange-100 text-orange-700', normal:'bg-blue-100 text-blue-700', low:'bg-gray-100 text-gray-600' }
  const PRIORITY_LABEL: Record<string,string> = { urgent:'জরুরি', high:'উচ্চ', normal:'সাধারণ', low:'কম' }

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="bg-gradient-to-r from-indigo-700 to-purple-600 px-4 pt-10 pb-5 text-white">
        <button onClick={() => navigate(-1)} className="text-indigo-200 text-sm mb-2">← পরিকল্পনায় ফিরুন</button>
        <h1 className="text-xl font-bold">📅 সাপ্তাহিক বাজার সূচি</h1>
        <p className="text-indigo-100 text-xs mt-0.5">কোন দিন কোন বাজারে যাবেন তা নির্ধারণ করুন</p>
      </div>

      {/* Day tabs */}
      <div className="bg-white border-b border-gray-200 overflow-x-auto">
        <div className="flex">
          {DAYS.map(d => {
            const count = items.filter(i => i.day_of_week === d.dow && i.is_active).length
            return (
              <button key={d.dow} onClick={() => setActiveDay(d.dow)}
                className={`flex-shrink-0 px-4 py-3 text-xs font-semibold transition relative ${activeDay===d.dow ? 'text-indigo-700 border-b-2 border-indigo-700' : 'text-gray-500'}`}>
                {d.label}
                {count > 0 && <span className="absolute top-1.5 right-1 w-4 h-4 bg-indigo-600 text-white text-xs rounded-full flex items-center justify-center leading-none">{count}</span>}
              </button>
            )
          })}
        </div>
      </div>

      <div className="px-4 pt-4 space-y-3">
        {loading ? <div className="text-center py-16 text-gray-400">লোড হচ্ছে...</div>
        : dayItems.length === 0 ? (
          <div className="text-center py-10 text-gray-400">
            <p className="text-sm">{DAYS.find(d=>d.dow===activeDay)?.label}-এর কোনো সূচি নেই</p>
          </div>
        ) : dayItems.map(item => (
          <div key={item.id} className={`bg-white rounded-2xl border shadow-sm p-4 ${!item.is_active ? 'opacity-50' : 'border-gray-100'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-gray-900">{item.party_name ?? item.market_area ?? 'মার্কেট'}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${PRIORITY_BADGE[item.priority]}`}>{PRIORITY_LABEL[item.priority]}</span>
                  {!item.is_active && <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">নিষ্ক্রিয়</span>}
                </div>
                {item.party_name && item.market_area && <p className="text-xs text-gray-500 mt-0.5">{item.market_area}</p>}
                {item.notes && <p className="text-xs text-gray-400 mt-1 italic">{item.notes}</p>}
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => toggleActive(item.id, item.is_active)}
                  className={`text-xs px-2.5 py-1.5 rounded-lg font-medium ${item.is_active ? 'bg-gray-100 text-gray-600' : 'bg-green-100 text-green-700'}`}>
                  {item.is_active ? 'বন্ধ' : 'চালু'}
                </button>
                <button onClick={() => deleteItem(item.id)} className="text-xs bg-red-50 text-red-600 px-2.5 py-1.5 rounded-lg">🗑️</button>
              </div>
            </div>
          </div>
        ))}

        {/* Add button */}
        {!adding ? (
          <button onClick={() => { setAdding(true); setAddDow(activeDay) }}
            className="w-full py-3 border-2 border-dashed border-indigo-200 text-indigo-700 rounded-2xl text-sm font-medium">
            + {DAYS.find(d=>d.dow===activeDay)?.label}-এ যোগ করুন
          </button>
        ) : (
          <div className="bg-white rounded-2xl border border-indigo-200 p-4 space-y-3">
            <p className="text-sm font-semibold text-gray-700">নতুন সূচি যোগ</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {DAYS.map(d => (
                <button key={d.dow} onClick={() => setAddDow(d.dow)}
                  className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium ${addDow===d.dow ? 'bg-indigo-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                  {d.label}
                </button>
              ))}
            </div>
            <input type="text" value={addMarket} onChange={e => setAddMarket(e.target.value)}
              placeholder="মার্কেট/এলাকার নাম (যেমন: কর্ণফুলী মার্কেট)"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div>
              <p className="text-xs text-gray-500 mb-1">নির্দিষ্ট দোকান (ঐচ্ছিক)</p>
              <input type="text" value={addPartyQ} onChange={e => setAddPartyQ(e.target.value)}
                placeholder="দোকানের নাম খুঁজুন..."
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
              {addPartyQ.length > 1 && (
                <div className="max-h-36 overflow-y-auto border border-gray-100 rounded-xl mt-1 divide-y">
                  {parties.filter(p => p.name.toLowerCase().includes(addPartyQ.toLowerCase())).slice(0,6).map(p => (
                    <button key={p.id} onClick={() => { setAddParty(p.id); setAddPartyQ(p.name) }}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 ${addParty===p.id ? 'bg-indigo-50 font-semibold' : ''}`}>
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {Object.entries(PRIORITY_LABEL).map(([k,l]) => (
                <button key={k} onClick={() => setAddPriority(k)}
                  className={`flex-1 text-xs py-1.5 rounded-xl font-medium transition ${addPriority===k ? 'bg-indigo-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                  {l}
                </button>
              ))}
            </div>
            <input type="text" value={addNotes} onChange={e => setAddNotes(e.target.value)}
              placeholder="নোট (ঐচ্ছিক)" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button onClick={() => setAdding(false)} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600">বাতিল</button>
              <button onClick={addItem} disabled={(!addMarket && !addParty) || saving}
                className="flex-1 py-2.5 bg-indigo-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                {saving ? 'যোগ হচ্ছে...' : 'যোগ করুন'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    </MobileLayout>
  )
}
