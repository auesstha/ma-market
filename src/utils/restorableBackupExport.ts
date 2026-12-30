/**
 * restorableBackupExport.ts
 * AMA Metal — Full restorable JSON backup.
 *
 * Exports all raw tables as a structured JSON file that can be
 * re-imported via /admin/import to fully restore the system.
 *
 * Table order respects FK dependencies so upsert works in sequence.
 */

import { supabase } from '../supabase'

export interface RestorableBackupMeta {
  version: string
  exported_at: string
  exported_by_email: string
  app: string
  table_counts: Record<string, number>
}

export interface RestorableBackup {
  meta: RestorableBackupMeta
  // Master / reference tables (no FK to other app tables)
  payment_accounts:     unknown[]
  cost_centers:         unknown[]
  expense_items:        unknown[]
  parties:              unknown[]
  products:             unknown[]
  materials:            unknown[]
  // Worker tables (depend on parties)
  workers:              unknown[]
  salary_history:       unknown[]
  // Transactional tables (depend on the above)
  transactions:         unknown[]   // includes soft-deleted for full restore
  production_log:       unknown[]
  bhatti_log:           unknown[]
  attendance_weekly:    unknown[]
  attendance_monthly:   unknown[]
  outside_labour_bills: unknown[]
  trips:                unknown[]
  loans:                unknown[]
  assets:               unknown[]
  physical_stock_counts:unknown[]
}

const EXPORT_ORDER: Array<keyof Omit<RestorableBackup, 'meta'>> = [
  'payment_accounts',
  'cost_centers',
  'expense_items',
  'parties',
  'products',
  'materials',
  'workers',
  'salary_history',
  'transactions',
  'production_log',
  'bhatti_log',
  'attendance_weekly',
  'attendance_monthly',
  'outside_labour_bills',
  'trips',
  'loans',
  'assets',
  'physical_stock_counts',
]

const TABLE_LABELS: Record<string, string> = {
  payment_accounts:     'হিসাব',
  cost_centers:         'কস্ট সেন্টার',
  expense_items:        'ব্যয় আইটেম',
  parties:              'পক্ষসমূহ',
  products:             'পণ্য',
  materials:            'কাঁচামাল',
  workers:              'শ্রমিক',
  salary_history:       'বেতন ইতিহাস',
  transactions:         'লেনদেন (সম্পূর্ণ)',
  production_log:       'উৎপাদন লগ',
  bhatti_log:           'ভাট্টি লগ',
  attendance_weekly:    'সাপ্তাহিক হাজিরা',
  attendance_monthly:   'মাসিক হাজিরা',
  outside_labour_bills: 'বাইরের শ্রম বিল',
  trips:                'ট্রিপ',
  loans:                'ঋণ',
  assets:               'সম্পদ',
  physical_stock_counts:'ভৌত মজুদ গণনা',
}

export async function exportRestorableBackup(
  userEmail: string,
  onProgress?: (msg: string) => void,
): Promise<void> {
  const log = (msg: string) => onProgress?.(msg)

  log('🔄 পুনরুদ্ধারযোগ্য ব্যাকআপ শুরু হচ্ছে…')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: Record<string, any[]> = {}
  const counts: Record<string, number> = {}

  for (const table of EXPORT_ORDER) {
    const label = TABLE_LABELS[table] ?? table
    log(`📋 ${label}…`)
    const { data: rows, error } = await supabase
      .from(table)
      .select('*')
      .order('created_at', { ascending: true })

    if (error) {
      log(`⚠ ${label}: ${error.message}`)
      data[table] = []
      counts[table] = 0
    } else {
      data[table] = rows ?? []
      counts[table] = (rows ?? []).length
      log(`✓ ${label}: ${counts[table]} সারি`)
    }
  }

  const exportedAt = new Date().toISOString()
  const exportedAtBn = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })

  const backup: RestorableBackup = {
    meta: {
      version: '2.0',
      exported_at: exportedAt,
      exported_by_email: userEmail,
      app: 'MA Market — AMA Metal GI Wire Factory',
      table_counts: counts,
    },
    payment_accounts:     data.payment_accounts,
    cost_centers:         data.cost_centers,
    expense_items:        data.expense_items,
    parties:              data.parties,
    products:             data.products,
    materials:            data.materials,
    workers:              data.workers,
    salary_history:       data.salary_history,
    transactions:         data.transactions,
    production_log:       data.production_log,
    bhatti_log:           data.bhatti_log,
    attendance_weekly:    data.attendance_weekly,
    attendance_monthly:   data.attendance_monthly,
    outside_labour_bills: data.outside_labour_bills,
    trips:                data.trips,
    loans:                data.loans,
    assets:               data.assets,
    physical_stock_counts:data.physical_stock_counts,
  }

  const totalRecords = Object.values(counts).reduce((s, n) => s + n, 0)
  log(`💾 ফাইল তৈরি হচ্ছে… (${totalRecords.toLocaleString()} রেকর্ড)`)

  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).replace(/-/g, '')
  a.href = url
  a.download = `AMA_Metal_Restore_Backup_${dateStr}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  log(`✅ ডাউনলোড সম্পন্ন — ${totalRecords.toLocaleString()} রেকর্ড · ${exportedAtBn}`)
}
