// Permission key registry for MA Market field-sales management system.
// All keys are formatted as "module.action".
// Bengali labels are used throughout the UI.
// Modules reflect actual active routes in App.tsx — no factory/ERP legacy.

export interface PermissionDef {
  key: string
  labelBn: string
  labelEn: string
  group: 'দেখা' | 'এন্ট্রি' | 'সম্পাদনা' | 'আর্থিক' | 'অনুমোদন' | 'রিপোর্ট'
}

export interface ModuleDef {
  key: string
  labelBn: string
  icon: string
  permissions: PermissionDef[]
}

// ---------------------------------------------------------------------------
// Module definitions — reflects actual MA Market features
// ---------------------------------------------------------------------------

export const PERMISSION_MODULES: ModuleDef[] = [
  // ── Dashboard ─────────────────────────────────────────────────────────────
  {
    key: 'dashboard',
    labelBn: 'ড্যাশবোর্ড',
    icon: '🏠',
    permissions: [
      { key: 'dashboard.view',                  labelBn: 'ড্যাশবোর্ড দেখা',               labelEn: 'View dashboard',                group: 'দেখা' },
      { key: 'dashboard.view_today_sales',       labelBn: 'আজকের বিক্রয় দেখা',             labelEn: 'View today sales',              group: 'আর্থিক' },
      { key: 'dashboard.view_today_collection',  labelBn: 'আজকের আদায় দেখা',               labelEn: 'View today collections',        group: 'আর্থিক' },
      { key: 'dashboard.view_outstanding',       labelBn: 'মোট বকেয়া দেখা',                labelEn: 'View total outstanding',        group: 'আর্থিক' },
      { key: 'dashboard.view_pending_cheques',   labelBn: 'পেন্ডিং চেক দেখা',              labelEn: 'View pending cheques',          group: 'আর্থিক' },
      { key: 'dashboard.view_pending_rates',     labelBn: 'পেন্ডিং রেট দেখা',              labelEn: 'View pending rate deliveries',  group: 'দেখা' },
      { key: 'dashboard.view_market_plan',       labelBn: 'বাজার পরিকল্পনা দেখা',           labelEn: 'View daily market plan',        group: 'দেখা' },
      { key: 'dashboard.view_tasks',             labelBn: 'কাজের সারাংশ দেখা',             labelEn: 'View task summary',             group: 'দেখা' },
    ],
  },

  // ── Customers / Shops ─────────────────────────────────────────────────────
  {
    key: 'customers',
    labelBn: 'গ্রাহক / দোকান',
    icon: '🏪',
    permissions: [
      { key: 'customers.view',                 labelBn: 'গ্রাহক তালিকা দেখা',            labelEn: 'View customer list',               group: 'দেখা' },
      { key: 'customers.search',               labelBn: 'গ্রাহক অনুসন্ধান',              labelEn: 'Search customers',                 group: 'দেখা' },
      { key: 'customers.create',               labelBn: 'নতুন গ্রাহক তৈরি',              labelEn: 'Create customer',                  group: 'এন্ট্রি' },
      { key: 'customers.edit',                 labelBn: 'গ্রাহক তথ্য সম্পাদনা',          labelEn: 'Edit customer info',               group: 'সম্পাদনা' },
      { key: 'customers.archive',              labelBn: 'গ্রাহক আর্কাইভ',               labelEn: 'Archive customer',                 group: 'সম্পাদনা' },
      { key: 'customers.view_contact',         labelBn: 'যোগাযোগ তথ্য দেখা',            labelEn: 'View contact details',             group: 'দেখা' },
      { key: 'customers.view_ledger',          labelBn: 'গ্রাহক লেজার দেখা',             labelEn: 'View customer ledger',             group: 'দেখা' },
      { key: 'customers.view_outstanding',     labelBn: 'বকেয়া দেখা',                   labelEn: 'View outstanding balance',         group: 'আর্থিক' },
      { key: 'customers.view_advances',        labelBn: 'অগ্রিম দেখা',                  labelEn: 'View customer advances',           group: 'আর্থিক' },
      { key: 'customers.set_credit_limit',     labelBn: 'ক্রেডিট সীমা নির্ধারণ',         labelEn: 'Set credit limit',                 group: 'আর্থিক' },
      { key: 'customers.set_opening_balance',  labelBn: 'প্রারম্ভিক ব্যালেন্স নির্ধারণ', labelEn: 'Set opening balance',              group: 'আর্থিক' },
      { key: 'customers.view_history',         labelBn: 'লেনদেন ইতিহাস দেখা',            labelEn: 'View transaction history',         group: 'দেখা' },
      { key: 'customers.export',               labelBn: 'গ্রাহক তালিকা এক্সপোর্ট',        labelEn: 'Export customer list',             group: 'রিপোর্ট' },
      { key: 'customers.print_statement',      labelBn: 'স্টেটমেন্ট প্রিন্ট',             labelEn: 'Print customer statement',         group: 'রিপোর্ট' },
      { key: 'customers.confirm_balance',      labelBn: 'ব্যালেন্স নিশ্চিত করা',          labelEn: 'Confirm balance',                  group: 'এন্ট্রি' },
    ],
  },

  // ── Sales ─────────────────────────────────────────────────────────────────
  {
    key: 'sales',
    labelBn: 'বিক্রয়',
    icon: '🛒',
    permissions: [
      { key: 'sales.view',                   labelBn: 'বিক্রয় তালিকা দেখা',             labelEn: 'View sales',                       group: 'দেখা' },
      { key: 'sales.create',                 labelBn: 'বিক্রয় তৈরি (স্মার্ট)',           labelEn: 'Create sale (smart form)',         group: 'এন্ট্রি' },
      { key: 'sales.create_quick',           labelBn: 'দ্রুত বিক্রয়',                   labelEn: 'Quick sale',                       group: 'এন্ট্রি' },
      { key: 'sales.create_pending_rate',    labelBn: 'পেন্ডিং রেট বিক্রয়',             labelEn: 'Rate-pending delivery',            group: 'এন্ট্রি' },
      { key: 'sales.finalize_rate',          labelBn: 'পেন্ডিং রেট চূড়ান্ত',             labelEn: 'Finalize pending rate',            group: 'এন্ট্রি' },
      { key: 'sales.edit_draft',             labelBn: 'খসড়া বিক্রয় সম্পাদনা',           labelEn: 'Edit draft sale',                  group: 'সম্পাদনা' },
      { key: 'sales.request_correction',     labelBn: 'সংশোধন অনুরোধ',                  labelEn: 'Request sale correction',          group: 'সম্পাদনা' },
      { key: 'sales.request_cancellation',   labelBn: 'বাতিল অনুরোধ',                   labelEn: 'Request sale cancellation',        group: 'সম্পাদনা' },
      { key: 'sales.backdate',               labelBn: 'পুরনো তারিখে বিক্রয়',             labelEn: 'Backdate sale',                    group: 'সম্পাদনা' },
      { key: 'sales.view_rate',              labelBn: 'বিক্রয় হার দেখা',                labelEn: 'View selling rate',                group: 'দেখা' },
      { key: 'sales.override_rate',          labelBn: 'নির্ধারিত হার পরিবর্তন',          labelEn: 'Override suggested rate',          group: 'আর্থিক' },
      { key: 'sales.set_discount',           labelBn: 'ছাড় দেওয়া',                     labelEn: 'Apply discount',                   group: 'আর্থিক' },
      { key: 'sales.view_discount',          labelBn: 'ছাড় দেখা',                       labelEn: 'View discount',                    group: 'দেখা' },
      { key: 'sales.export',                 labelBn: 'বিক্রয় এক্সপোর্ট',               labelEn: 'Export sales',                     group: 'রিপোর্ট' },
      { key: 'sales.direct_post',            labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)',    labelEn: 'Direct post without approval',     group: 'অনুমোদন' },
    ],
  },

  // ── Collections ───────────────────────────────────────────────────────────
  {
    key: 'collections',
    labelBn: 'আদায়',
    icon: '💵',
    permissions: [
      { key: 'collections.view',                  labelBn: 'আদায় দেখা',                   labelEn: 'View collections',                 group: 'দেখা' },
      { key: 'collections.create_cash',           labelBn: 'নগদ আদায় এন্ট্রি',            labelEn: 'Record cash collection',           group: 'এন্ট্রি' },
      { key: 'collections.create_advance',        labelBn: 'অগ্রিম আদায় এন্ট্রি',         labelEn: 'Record advance collection',        group: 'এন্ট্রি' },
      { key: 'collections.create_partial',        labelBn: 'আংশিক আদায় এন্ট্রি',          labelEn: 'Record partial collection',        group: 'এন্ট্রি' },
      { key: 'collections.allocate_payment',      labelBn: 'পেমেন্ট বরাদ্দ',               labelEn: 'Allocate payment',                 group: 'এন্ট্রি' },
      { key: 'collections.request_correction',    labelBn: 'আদায় সংশোধন অনুরোধ',          labelEn: 'Request collection correction',    group: 'সম্পাদনা' },
      { key: 'collections.request_cancellation',  labelBn: 'আদায় বাতিল অনুরোধ',           labelEn: 'Request collection cancellation',  group: 'সম্পাদনা' },
      { key: 'collections.view_history',          labelBn: 'আদায় ইতিহাস দেখা',            labelEn: 'View collection history',          group: 'দেখা' },
      { key: 'collections.export',                labelBn: 'আদায় এক্সপোর্ট',              labelEn: 'Export collections',               group: 'রিপোর্ট' },
      { key: 'collections.direct_post',           labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', labelEn: 'Direct post without approval',    group: 'অনুমোদন' },
    ],
  },

  // ── Cheques ───────────────────────────────────────────────────────────────
  {
    key: 'cheques',
    labelBn: 'চেক ব্যবস্থাপনা',
    icon: '🏦',
    permissions: [
      { key: 'cheques.view',                    labelBn: 'চেক রেজিস্টার দেখা',            labelEn: 'View cheque register',             group: 'দেখা' },
      { key: 'cheques.receive',                 labelBn: 'চেক গ্রহণ',                     labelEn: 'Receive cheque',                   group: 'এন্ট্রি' },
      { key: 'cheques.view_details',            labelBn: 'চেক বিস্তারিত দেখা',            labelEn: 'View cheque details',              group: 'দেখা' },
      { key: 'cheques.view_attachments',        labelBn: 'চেক সংযুক্তি দেখা',            labelEn: 'View cheque attachments',          group: 'দেখা' },
      { key: 'cheques.record_cashing',          labelBn: 'চেক নগদায়ন রেকর্ড',            labelEn: 'Record cheque cashing',            group: 'এন্ট্রি' },
      { key: 'cheques.record_returned',         labelBn: 'ফেরত চেক রেকর্ড',              labelEn: 'Record returned cheque',           group: 'এন্ট্রি' },
      { key: 'cheques.record_cash_recovery',    labelBn: 'ফেরত চেকের নগদ আদায়',         labelEn: 'Record returned cheque cash recovery', group: 'এন্ট্রি' },
      { key: 'cheques.record_partial_recovery', labelBn: 'আংশিক আদায়',                  labelEn: 'Record partial recovery',          group: 'এন্ট্রি' },
      { key: 'cheques.record_replacement',      labelBn: 'প্রতিস্থাপন চেক',              labelEn: 'Record replacement cheque',        group: 'এন্ট্রি' },
      { key: 'cheques.schedule_followup',       labelBn: 'ফলো-আপ নির্ধারণ',              labelEn: 'Schedule cheque follow-up',        group: 'এন্ট্রি' },
      { key: 'cheques.request_correction',      labelBn: 'চেক সংশোধন অনুরোধ',            labelEn: 'Request cheque correction',        group: 'সম্পাদনা' },
      { key: 'cheques.request_cancellation',    labelBn: 'চেক বাতিল অনুরোধ',             labelEn: 'Request cheque cancellation',      group: 'সম্পাদনা' },
      { key: 'cheques.view_history',            labelBn: 'চেক ইতিহাস দেখা',              labelEn: 'View cheque history',              group: 'দেখা' },
      { key: 'cheques.export',                  labelBn: 'চেক রিপোর্ট এক্সপোর্ট',         labelEn: 'Export cheque report',             group: 'রিপোর্ট' },
      { key: 'cheques.direct_post',             labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', labelEn: 'Direct post without approval',    group: 'অনুমোদন' },
    ],
  },

  // ── Returns & Adjustments ─────────────────────────────────────────────────
  {
    key: 'returns',
    labelBn: 'ফেরত ও সমন্বয়',
    icon: '↩️',
    permissions: [
      { key: 'returns.view',                   labelBn: 'ফেরত তালিকা দেখা',             labelEn: 'View returns list',                group: 'দেখা' },
      { key: 'returns.create_product_return',  labelBn: 'পণ্য ফেরত এন্ট্রি',            labelEn: 'Record product return',            group: 'এন্ট্রি' },
      { key: 'returns.create_pending_return',  labelBn: 'পেন্ডিং রেট পণ্য ফেরত',        labelEn: 'Record pending-rate return',       group: 'এন্ট্রি' },
      { key: 'returns.create_adjustment',      labelBn: 'আর্থিক সমন্বয় এন্ট্রি',        labelEn: 'Record financial adjustment',      group: 'এন্ট্রি' },
      { key: 'returns.request_correction',     labelBn: 'সংশোধন অনুরোধ',               labelEn: 'Request correction',               group: 'সম্পাদনা' },
      { key: 'returns.view_history',           labelBn: 'ফেরত ইতিহাস দেখা',            labelEn: 'View return history',              group: 'দেখা' },
      { key: 'returns.export',                 labelBn: 'ফেরত এক্সপোর্ট',              labelEn: 'Export returns',                   group: 'রিপোর্ট' },
      { key: 'returns.direct_post',            labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', labelEn: 'Direct post without approval',    group: 'অনুমোদন' },
    ],
  },

  // ── Orders ────────────────────────────────────────────────────────────────
  {
    key: 'orders',
    labelBn: 'অর্ডার',
    icon: '📋',
    permissions: [
      { key: 'orders.view',              labelBn: 'অর্ডার তালিকা দেখা',            labelEn: 'View orders',                      group: 'দেখা' },
      { key: 'orders.create',            labelBn: 'নতুন অর্ডার তৈরি',              labelEn: 'Create order',                     group: 'এন্ট্রি' },
      { key: 'orders.edit',              labelBn: 'অর্ডার সম্পাদনা',               labelEn: 'Edit order',                       group: 'সম্পাদনা' },
      { key: 'orders.convert_to_sale',   labelBn: 'অর্ডার থেকে বিক্রয়',           labelEn: 'Convert order to sale',            group: 'এন্ট্রি' },
      { key: 'orders.view_history',      labelBn: 'অর্ডার ইতিহাস দেখা',            labelEn: 'View order history',               group: 'দেখা' },
      { key: 'orders.export',            labelBn: 'অর্ডার এক্সপোর্ট',              labelEn: 'Export orders',                    group: 'রিপোর্ট' },
    ],
  },

  // ── Market Visit Planner ─────────────────────────────────────────────────
  {
    key: 'planner',
    labelBn: 'বাজার পরিকল্পনা',
    icon: '🗺️',
    permissions: [
      { key: 'planner.view',                 labelBn: 'দৈনিক পরিকল্পনা দেখা',           labelEn: 'View daily plan',                  group: 'দেখা' },
      { key: 'planner.create_plan',          labelBn: 'ভিজিট পরিকল্পনা তৈরি',           labelEn: 'Create visit plan',                group: 'এন্ট্রি' },
      { key: 'planner.select_shops',         labelBn: 'দোকান নির্বাচন',                 labelEn: 'Select shops for visit',           group: 'এন্ট্রি' },
      { key: 'planner.set_collection_target',labelBn: 'আদায় লক্ষ্যমাত্রা নির্ধারণ',    labelEn: 'Set collection target',            group: 'এন্ট্রি' },
      { key: 'planner.complete_visit',       labelBn: 'ভিজিট সম্পন্ন করা',              labelEn: 'Complete visit',                   group: 'এন্ট্রি' },
      { key: 'planner.skip_visit',           labelBn: 'ভিজিট বাদ দেওয়া',               labelEn: 'Skip visit',                       group: 'এন্ট্রি' },
      { key: 'planner.reschedule',           labelBn: 'ভিজিট পুনঃনির্ধারণ',             labelEn: 'Reschedule visit',                 group: 'এন্ট্রি' },
      { key: 'planner.record_notes',         labelBn: 'মিটিং নোট লেখা',               labelEn: 'Record meeting notes',             group: 'এন্ট্রি' },
      { key: 'planner.record_promise',       labelBn: 'পেমেন্ট প্রতিশ্রুতি রেকর্ড',    labelEn: 'Record payment promise',           group: 'এন্ট্রি' },
      { key: 'planner.view_private_notes',   labelBn: 'ব্যক্তিগত নোট দেখা',            labelEn: 'View private notes',               group: 'দেখা' },
      { key: 'planner.view_progress',        labelBn: 'আদায় অগ্রগতি দেখা',            labelEn: 'View collection progress',         group: 'দেখা' },
      { key: 'planner.view_weekly_schedule', labelBn: 'সাপ্তাহিক সূচি দেখা',           labelEn: 'View weekly schedule',             group: 'দেখা' },
      { key: 'planner.view_payment_promises',labelBn: 'পেমেন্ট প্রতিশ্রুতি দেখা',      labelEn: 'View payment promises',            group: 'দেখা' },
      { key: 'planner.view_visit_history',      labelBn: 'ভিজিট ইতিহাস দেখা',             labelEn: 'View visit history',               group: 'দেখা' },
      { key: 'planner.view_supplied_shops',    labelBn: 'আজকের মাল দেওয়া দোকান দেখা',   labelEn: 'View today supplied shops',        group: 'দেখা' },
      { key: 'planner.view_outstanding_list',  labelBn: 'বকেয়া তালিকা দেখা (প্লানার)',   labelEn: 'View outstanding shops in planner',group: 'আর্থিক' },
      { key: 'planner.bulk_add_shops',         labelBn: 'সব দোকান একসাথে যোগ করা',       labelEn: 'Bulk add shops to plan',           group: 'এন্ট্রি' },
      { key: 'planner.view_collection_progress',labelBn: 'আদায় অগ্রগতি (বিস্তারিত)',    labelEn: 'View detailed collection progress',group: 'আর্থিক' },
    ],
  },

  // ── Tasks & Calendar ─────────────────────────────────────────────────────
  {
    key: 'tasks',
    labelBn: 'কাজ ও ক্যালেন্ডার',
    icon: '✅',
    permissions: [
      { key: 'tasks.view',           labelBn: 'নিজের কাজ দেখা',             labelEn: 'View own tasks',                   group: 'দেখা' },
      { key: 'tasks.view_all',       labelBn: 'সবার কাজ দেখা',              labelEn: 'View all users tasks',             group: 'দেখা' },
      { key: 'tasks.create',         labelBn: 'কাজ তৈরি',                   labelEn: 'Create task',                      group: 'এন্ট্রি' },
      { key: 'tasks.edit',           labelBn: 'কাজ সম্পাদনা',               labelEn: 'Edit task',                        group: 'সম্পাদনা' },
      { key: 'tasks.delete',         labelBn: 'কাজ মুছা',                   labelEn: 'Delete task',                      group: 'সম্পাদনা' },
      { key: 'tasks.assign_others',  labelBn: 'অন্যকে কাজ দেওয়া',           labelEn: 'Assign task to others',            group: 'এন্ট্রি' },
      { key: 'tasks.view_calendar',  labelBn: 'ক্যালেন্ডার দেখা',            labelEn: 'View task calendar',               group: 'দেখা' },
    ],
  },

  // ── Reports & Exports ─────────────────────────────────────────────────────
  {
    key: 'reports',
    labelBn: 'রিপোর্ট ও এক্সপোর্ট',
    icon: '📊',
    permissions: [
      { key: 'reports.view',                   labelBn: 'রিপোর্ট দেখা',                  labelEn: 'View reports',                     group: 'দেখা' },
      { key: 'reports.daily_statement',        labelBn: 'দৈনিক বিবৃতি রিপোর্ট',         labelEn: 'Daily statement report',           group: 'রিপোর্ট' },
      { key: 'reports.sales_report',           labelBn: 'বিক্রয় রিপোর্ট',               labelEn: 'Sales report',                     group: 'রিপোর্ট' },
      { key: 'reports.collection_report',      labelBn: 'আদায় রিপোর্ট',                 labelEn: 'Collection report',                group: 'রিপোর্ট' },
      { key: 'reports.outstanding_report',     labelBn: 'বকেয়া রিপোর্ট',               labelEn: 'Outstanding report',               group: 'রিপোর্ট' },
      { key: 'reports.cheque_report',          labelBn: 'চেক রিপোর্ট',                  labelEn: 'Cheque report',                    group: 'রিপোর্ট' },
      { key: 'reports.pending_rate_report',    labelBn: 'পেন্ডিং রেট রিপোর্ট',           labelEn: 'Pending rate report',              group: 'রিপোর্ট' },
      { key: 'reports.monthly_meeting',        labelBn: 'মাসিক মিটিং রিপোর্ট',          labelEn: 'Monthly meeting report',           group: 'রিপোর্ট' },
      { key: 'reports.visit_report',           labelBn: 'ভিজিট রিপোর্ট',                labelEn: 'Market visit report',              group: 'রিপোর্ট' },
      { key: 'reports.party_ledger',           labelBn: 'পার্টি লেজার রিপোর্ট',         labelEn: 'Party ledger report',              group: 'রিপোর্ট' },
      { key: 'reports.cashbook_report',        labelBn: 'ক্যাশবুক রিপোর্ট',              labelEn: 'Cashbook report',                  group: 'রিপোর্ট' },
      { key: 'reports.export_pdf',             labelBn: 'PDF এক্সপোর্ট',                 labelEn: 'Export to PDF',                    group: 'রিপোর্ট' },
      { key: 'reports.export_excel',           labelBn: 'Excel এক্সপোর্ট',              labelEn: 'Export to Excel',                  group: 'রিপোর্ট' },
      { key: 'reports.export_image',           labelBn: 'ছবি হিসেবে এক্সপোর্ট',          labelEn: 'Export as image (PNG/JPG)',         group: 'রিপোর্ট' },
      { key: 'reports.share',                  labelBn: 'রিপোর্ট শেয়ার করা',             labelEn: 'Share report (native share)',       group: 'রিপোর্ট' },
      { key: 'reports.print_statement',        labelBn: 'স্টেটমেন্ট প্রিন্ট',            labelEn: 'Print ledger statement',           group: 'রিপোর্ট' },
    ],
  },

  // ── Cashbook ──────────────────────────────────────────────────────────────
  {
    key: 'cashbook',
    labelBn: 'ক্যাশবুক',
    icon: '📒',
    permissions: [
      { key: 'cashbook.view',              labelBn: 'ক্যাশবুক দেখা',                labelEn: 'View cashbook',                    group: 'দেখা' },
      { key: 'cashbook.create',            labelBn: 'এন্ট্রি তৈরি',                 labelEn: 'Create entry',                     group: 'এন্ট্রি' },
      { key: 'cashbook.edit',              labelBn: 'এন্ট্রি সম্পাদনা',             labelEn: 'Edit entry',                       group: 'সম্পাদনা' },
      { key: 'cashbook.delete',            labelBn: 'এন্ট্রি মুছা',                 labelEn: 'Delete entry',                     group: 'সম্পাদনা' },
      { key: 'cashbook.backdate',          labelBn: 'পুরনো তারিখে এন্ট্রি',         labelEn: 'Backdate entry',                   group: 'সম্পাদনা' },
      { key: 'cashbook.view_balance',      labelBn: 'ক্যাশ ব্যালেন্স দেখা',         labelEn: 'View cash balance',                group: 'আর্থিক' },
      { key: 'cashbook.view_rate',         labelBn: 'হার দেখা',                     labelEn: 'View rates',                       group: 'দেখা' },
      { key: 'cashbook.print_voucher',     labelBn: 'ভাউচার প্রিন্ট',               labelEn: 'Print voucher',                    group: 'রিপোর্ট' },
      { key: 'cashbook.export',            labelBn: 'ক্যাশবুক এক্সপোর্ট',           labelEn: 'Export cashbook',                  group: 'রিপোর্ট' },
      { key: 'cashbook.view_pending_rates',labelBn: 'পেন্ডিং রেট দেখা',             labelEn: 'View pending rates',               group: 'দেখা' },
    ],
  },

  // ── Calculator ────────────────────────────────────────────────────────────
  {
    key: 'calculator',
    labelBn: 'স্মার্ট ক্যালকুলেটর',
    icon: '🧮',
    permissions: [
      { key: 'calculator.use',                    labelBn: 'ক্যালকুলেটর ব্যবহার',           labelEn: 'Use smart calculator',              group: 'দেখা' },
      { key: 'calculator.apply_to_form',          labelBn: 'ফর্মে রেট প্রয়োগ',               labelEn: 'Apply rate to online form',         group: 'এন্ট্রি' },
      { key: 'calculator.manage_defaults',        labelBn: 'ডিফল্ট সেটিংস পরিবর্তন',         labelEn: 'Manage calculator defaults',         group: 'সম্পাদনা' },
    ],
  },

  // ── Accounting Doctor ─────────────────────────────────────────────────────
  {
    key: 'accounting_doctor',
    labelBn: 'হিসাব স্বাস্থ্য পরীক্ষা',
    icon: '🏥',
    permissions: [
      { key: 'accounting_doctor.view',            labelBn: 'ডাক্তার রিপোর্ট দেখা',           labelEn: 'View accounting doctor report',     group: 'দেখা' },
      { key: 'accounting_doctor.run_check',       labelBn: 'স্বাস্থ্য পরীক্ষা চালানো',        labelEn: 'Run health check',                  group: 'এন্ট্রি' },
      { key: 'accounting_doctor.view_details',    labelBn: 'বিস্তারিত সমস্যা দেখা',           labelEn: 'View detailed discrepancies',       group: 'দেখা' },
      { key: 'accounting_doctor.submit_correction',labelBn: 'সংশোধন অনুরোধ',                  labelEn: 'Submit correction request',         group: 'এন্ট্রি' },
    ],
  },

  // ── Customer Intelligence ─────────────────────────────────────────────────
  {
    key: 'customer_intelligence',
    labelBn: 'গ্রাহক বিশ্লেষণ',
    icon: '📊',
    permissions: [
      { key: 'customer_intelligence.view_diary',      labelBn: 'ব্যবসায়িক ডায়েরি দেখা',       labelEn: 'View business diary',               group: 'দেখা' },
      { key: 'customer_intelligence.create_note',     labelBn: 'ডায়েরি নোট তৈরি',              labelEn: 'Create diary note (online)',         group: 'এন্ট্রি' },
      { key: 'customer_intelligence.view_private',    labelBn: 'ব্যক্তিগত নোট দেখা',           labelEn: 'View private notes',                group: 'দেখা' },
      { key: 'customer_intelligence.view_inactive',   labelBn: 'নিষ্ক্রিয় গ্রাহক দেখা',       labelEn: 'View inactive customer alerts',     group: 'দেখা' },
      { key: 'customer_intelligence.view_patterns',   labelBn: 'ক্রয় ধরন বিশ্লেষণ দেখা',      labelEn: 'View purchase pattern analysis',    group: 'দেখা' },
      { key: 'customer_intelligence.view_returns',    labelBn: 'ফেরত বিশ্লেষণ দেখা',           labelEn: 'View return reason analysis',       group: 'দেখা' },
      { key: 'customer_intelligence.manage_return_reasons', labelBn: 'ফেরতের কারণ ব্যবস্থাপনা', labelEn: 'Manage return reasons',            group: 'সম্পাদনা' },
      { key: 'customer_intelligence.manage_inactivity', labelBn: 'নিষ্ক্রিয়তার সীমা নির্ধারণ', labelEn: 'Manage inactivity thresholds',     group: 'সম্পাদনা' },
    ],
  },

  // ── Master Data (Admin) ───────────────────────────────────────────────────
  {
    key: 'master_data',
    labelBn: 'মাস্টার ডেটা',
    icon: '🗂️',
    permissions: [
      { key: 'master_data.view',                labelBn: 'মাস্টার ডেটা দেখা',           labelEn: 'View master data',                 group: 'দেখা' },
      { key: 'master_data.create_party',        labelBn: 'পার্টি তৈরি',                 labelEn: 'Create party',                     group: 'এন্ট্রি' },
      { key: 'master_data.edit_party',          labelBn: 'পার্টি সম্পাদনা',             labelEn: 'Edit party',                       group: 'সম্পাদনা' },
      { key: 'master_data.create_product',      labelBn: 'পণ্য তৈরি',                   labelEn: 'Create product',                   group: 'এন্ট্রি' },
      { key: 'master_data.edit_product',        labelBn: 'পণ্য সম্পাদনা',               labelEn: 'Edit product',                     group: 'সম্পাদনা' },
      { key: 'master_data.manage_rates',        labelBn: 'পণ্যের হার ব্যবস্থাপনা',      labelEn: 'Manage product rates',             group: 'আর্থিক' },
      { key: 'master_data.manage_accounts',     labelBn: 'পেমেন্ট অ্যাকাউন্ট',          labelEn: 'Manage payment accounts',          group: 'সম্পাদনা' },
      { key: 'master_data.import_wizard',       labelBn: 'ডেটা আমদানি',                 labelEn: 'Import data wizard',               group: 'সম্পাদনা' },
      { key: 'master_data.export_backup',       labelBn: 'ব্যাকআপ এক্সপোর্ট',           labelEn: 'Export backup',                    group: 'রিপোর্ট' },
      { key: 'master_data.manage_documents',    labelBn: 'ডকুমেন্ট ব্যবস্থাপনা',        labelEn: 'Manage documents',                 group: 'সম্পাদনা' },
    ],
  },

  // ── Language & Name Management ────────────────────────────────────────────
  {
    key: 'lang',
    labelBn: 'ভাষা ও নাম ব্যবস্থাপনা',
    icon: '🌐',
    permissions: [
      // Name visibility
      { key: 'lang.view_bn',           labelBn: 'বাংলা নাম দেখা',                    labelEn: 'View Bengali names',              group: 'দেখা' },
      { key: 'lang.view_en',           labelBn: 'ইংরেজি নাম দেখা',                   labelEn: 'View English names',              group: 'দেখা' },
      { key: 'lang.view_both',         labelBn: 'উভয় ভাষায় নাম দেখা',               labelEn: 'View bilingual names',            group: 'দেখা' },
      // Search permissions
      { key: 'lang.search_bn',         labelBn: 'বাংলা নামে অনুসন্ধান',              labelEn: 'Search by Bengali name',          group: 'দেখা' },
      { key: 'lang.search_en',         labelBn: 'ইংরেজি নামে অনুসন্ধান',             labelEn: 'Search by English name',          group: 'দেখা' },
      // Entry language
      { key: 'lang.entry_bn',          labelBn: 'বাংলায় বিক্রয় এন্ট্রি',            labelEn: 'Bengali sales entry mode',        group: 'এন্ট্রি' },
      { key: 'lang.entry_en',          labelBn: 'ইংরেজিতে বিক্রয় এন্ট্রি',          labelEn: 'English sales entry mode',        group: 'এন্ট্রি' },
      { key: 'lang.entry_both',        labelBn: 'উভয় ভাষায় বিক্রয় এন্ট্রি',        labelEn: 'Bilingual sales entry',           group: 'এন্ট্রি' },
      // Personal control
      { key: 'lang.self_switch',       labelBn: 'নিজে ভাষা পরিবর্তন করা',            labelEn: 'Self language switching',         group: 'এন্ট্রি' },
      { key: 'lang.report_lang',       labelBn: 'রিপোর্টের ভাষা নির্বাচন',           labelEn: 'Select report language',          group: 'রিপোর্ট' },
      // Admin name management
      { key: 'lang.edit_bn_names',     labelBn: 'বাংলা নাম সম্পাদনা',               labelEn: 'Edit Bengali names',              group: 'সম্পাদনা' },
      { key: 'lang.edit_en_names',     labelBn: 'ইংরেজি নাম সম্পাদনা',              labelEn: 'Edit English names',              group: 'সম্পাদনা' },
      { key: 'lang.manage_aliases',    labelBn: 'বিকল্প নাম ব্যবস্থাপনা',            labelEn: 'Manage name aliases',             group: 'সম্পাদনা' },
      { key: 'lang.review_trans',      labelBn: 'অনুবাদ পরামর্শ অনুমোদন',           labelEn: 'Review translation suggestions',  group: 'অনুমোদন' },
      { key: 'lang.bulk_update',       labelBn: 'একসঙ্গে নাম আপডেট',                labelEn: 'Bulk update bilingual names',     group: 'সম্পাদনা' },
      { key: 'lang.manage_user_lang',  labelBn: 'ব্যবহারকারীর ভাষার অনুমতি',         labelEn: 'Manage user language permissions',group: 'সম্পাদনা' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Flat exports derived from PERMISSION_MODULES
// ---------------------------------------------------------------------------

/** All permission key strings, e.g. "customers.view", "sales.create", … */
export const PERMISSION_KEYS: string[] = PERMISSION_MODULES.flatMap(
  mod => mod.permissions.map(p => p.key)
)

/** Record<permissionKey, bengaliLabel> for quick label lookup */
export const PERMISSION_KEY_LABELS: Record<string, string> = Object.fromEntries(
  PERMISSION_MODULES.flatMap(mod => mod.permissions.map(p => [p.key, p.labelBn]))
)

// ---------------------------------------------------------------------------
// Permission Templates — MA Market role presets
// These are optional draft selections only — not auto-granted to any user.
// ---------------------------------------------------------------------------

export interface PermissionTemplate {
  name: string
  labelBn: string
  description: string
  keys: string[]
}

export const PERMISSION_TEMPLATES: PermissionTemplate[] = [
  {
    name: 'market_manager',
    labelBn: 'মার্কেট ম্যানেজার',
    description: 'বিক্রয়, আদায়, চেক, গ্রাহক, রিপোর্ট',
    keys: [
      'dashboard.view','dashboard.view_today_sales','dashboard.view_today_collection',
      'dashboard.view_outstanding','dashboard.view_pending_cheques','dashboard.view_pending_rates','dashboard.view_market_plan',
      'customers.view','customers.search','customers.create','customers.edit','customers.view_contact',
      'customers.view_ledger','customers.view_outstanding','customers.view_advances',
      'customers.set_credit_limit','customers.view_history','customers.print_statement',
      'sales.view','sales.create','sales.create_quick','sales.create_pending_rate','sales.finalize_rate',
      'sales.view_rate','sales.set_discount','sales.view_discount','sales.export',
      'collections.view','collections.create_cash','collections.create_advance',
      'collections.create_partial','collections.view_history','collections.export',
      'cheques.view','cheques.receive','cheques.view_details','cheques.view_attachments',
      'cheques.record_cashing','cheques.record_returned','cheques.record_cash_recovery',
      'cheques.schedule_followup','cheques.view_history','cheques.export',
      'returns.view','returns.create_product_return','returns.view_history',
      'orders.view','orders.create','orders.edit','orders.convert_to_sale',
      'planner.view','planner.create_plan','planner.select_shops','planner.set_collection_target',
      'planner.complete_visit','planner.skip_visit','planner.reschedule',
      'planner.record_notes','planner.record_promise','planner.view_progress',
      'planner.view_weekly_schedule','planner.view_payment_promises','planner.view_visit_history',
      'planner.view_supplied_shops','planner.view_outstanding_list','planner.bulk_add_shops','planner.view_collection_progress',
      'reports.view','reports.daily_statement','reports.sales_report','reports.collection_report',
      'reports.outstanding_report','reports.cheque_report','reports.pending_rate_report',
      'reports.party_ledger','reports.export_pdf','reports.export_image','reports.share','reports.print_statement',
      'cashbook.view','cashbook.view_balance','cashbook.view_rate','cashbook.view_pending_rates',
      'tasks.view','tasks.create','tasks.edit','tasks.view_calendar',
    ],
  },
  {
    name: 'sales_operator',
    labelBn: 'বিক্রয় অপারেটর',
    description: 'বিক্রয় তৈরি, গ্রাহক দেখা, পেন্ডিং রেট',
    keys: [
      'dashboard.view','dashboard.view_today_sales','dashboard.view_pending_rates',
      'customers.view','customers.search','customers.view_ledger','customers.view_outstanding','customers.view_contact',
      'sales.view','sales.create','sales.create_quick','sales.create_pending_rate','sales.view_rate','sales.view_discount',
      'orders.view','orders.create','orders.edit','orders.convert_to_sale',
      'cashbook.view','cashbook.view_rate','cashbook.view_pending_rates',
      'reports.view','reports.sales_report','reports.print_statement',
      'tasks.view','tasks.create','tasks.view_calendar',
    ],
  },
  {
    name: 'collection_operator',
    labelBn: 'আদায় অপারেটর',
    description: 'নগদ ও চেক আদায়, গ্রাহক বকেয়া',
    keys: [
      'dashboard.view','dashboard.view_today_collection','dashboard.view_outstanding','dashboard.view_pending_cheques',
      'customers.view','customers.search','customers.view_ledger','customers.view_outstanding',
      'customers.view_advances','customers.view_contact','customers.view_history',
      'collections.view','collections.create_cash','collections.create_advance',
      'collections.create_partial','collections.view_history',
      'cheques.view','cheques.receive','cheques.view_details','cheques.view_attachments',
      'cheques.record_cashing','cheques.record_returned','cheques.record_cash_recovery',
      'cheques.schedule_followup','cheques.view_history',
      'reports.view','reports.collection_report','reports.outstanding_report','reports.cheque_report',
      'reports.print_statement','reports.share',
      'tasks.view','tasks.create','tasks.view_calendar',
    ],
  },
  {
    name: 'visit_officer',
    labelBn: 'ভিজিট অফিসার',
    description: 'বাজার পরিকল্পনা, ভিজিট, নোট, প্রতিশ্রুতি',
    keys: [
      'dashboard.view','dashboard.view_market_plan','dashboard.view_today_sales','dashboard.view_today_collection',
      'customers.view','customers.search','customers.view_contact','customers.view_ledger','customers.view_outstanding',
      'planner.view','planner.create_plan','planner.select_shops','planner.set_collection_target',
      'planner.complete_visit','planner.skip_visit','planner.reschedule',
      'planner.record_notes','planner.record_promise','planner.view_private_notes',
      'planner.view_progress','planner.view_weekly_schedule','planner.view_payment_promises','planner.view_visit_history',
      'planner.view_supplied_shops','planner.view_outstanding_list','planner.bulk_add_shops','planner.view_collection_progress',
      'sales.view','sales.create','sales.create_quick','sales.view_rate',
      'collections.view','collections.create_cash','collections.create_advance',
      'orders.view','orders.create','orders.convert_to_sale',
      'reports.view','reports.visit_report','reports.monthly_meeting',
      'tasks.view','tasks.create','tasks.view_calendar',
    ],
  },
  {
    name: 'ledger_accountant',
    labelBn: 'লেজার হিসাবরক্ষক',
    description: 'ক্যাশবুক, গ্রাহক লেজার, আদায়, রিপোর্ট',
    keys: [
      'dashboard.view','dashboard.view_today_collection','dashboard.view_outstanding',
      'dashboard.view_pending_cheques','dashboard.view_pending_rates',
      'customers.view','customers.search','customers.view_ledger','customers.view_outstanding',
      'customers.view_advances','customers.view_history','customers.print_statement','customers.confirm_balance',
      'sales.view','sales.view_rate','sales.view_discount',
      'collections.view','collections.create_cash','collections.create_advance',
      'collections.create_partial','collections.allocate_payment','collections.view_history',
      'cheques.view','cheques.receive','cheques.view_details','cheques.view_attachments',
      'cheques.record_cashing','cheques.record_returned','cheques.record_cash_recovery',
      'cheques.view_history',
      'returns.view','returns.view_history',
      'cashbook.view','cashbook.create','cashbook.view_balance','cashbook.view_rate',
      'cashbook.print_voucher','cashbook.export','cashbook.view_pending_rates',
      'reports.view','reports.daily_statement','reports.collection_report','reports.outstanding_report',
      'reports.cheque_report','reports.party_ledger','reports.cashbook_report',
      'reports.export_pdf','reports.export_excel','reports.print_statement','reports.share',
    ],
  },
  {
    name: 'report_viewer',
    labelBn: 'রিপোর্ট ভিউয়ার',
    description: 'সব রিপোর্ট দেখার অনুমতি, কোনো এন্ট্রি নয়',
    keys: [
      'dashboard.view','dashboard.view_today_sales','dashboard.view_today_collection',
      'dashboard.view_outstanding','dashboard.view_pending_cheques','dashboard.view_pending_rates',
      'customers.view','customers.search','customers.view_ledger','customers.view_outstanding','customers.view_history',
      'sales.view','sales.view_rate',
      'collections.view','collections.view_history',
      'cheques.view','cheques.view_details','cheques.view_history',
      'returns.view','returns.view_history',
      'orders.view','orders.view_history',
      'cashbook.view','cashbook.view_rate','cashbook.view_pending_rates',
      'reports.view','reports.daily_statement','reports.sales_report','reports.collection_report',
      'reports.outstanding_report','reports.cheque_report','reports.pending_rate_report',
      'reports.party_ledger','reports.cashbook_report','reports.visit_report','reports.monthly_meeting',
      'reports.export_pdf','reports.export_excel','reports.export_image','reports.print_statement',
      'tasks.view','tasks.view_calendar',
    ],
  },
  {
    name: 'read_only',
    labelBn: 'শুধু দেখা',
    description: 'সব মডিউল দেখা, কোনো পরিবর্তন নয়',
    keys: [
      'dashboard.view',
      'customers.view','customers.search','customers.view_ledger',
      'sales.view','collections.view','cheques.view',
      'returns.view','orders.view','planner.view',
      'cashbook.view',
      'reports.view',
      'tasks.view','tasks.view_calendar',
    ],
  },
  {
    name: 'sales_entry_only',
    labelBn: 'শুধু বিক্রয় এন্ট্রি — রেট ছাড়া',
    description: 'শুধু ডেলিভারি রেকর্ড — কোনো আর্থিক তথ্য নেই',
    keys: [
      // Operational dashboard only — no financial widgets
      'dashboard.view',
      // Shop search/selection — operational info only (no balance/ledger)
      'customers.view',
      'customers.search',
      'customers.view_contact',
      // Sales: rate-free only; no view_rate, no override_rate, no discount, no direct_post
      'sales.view',
      'sales.create',
      'sales.create_quick',
      'sales.create_pending_rate',
      // Tasks for own work
      'tasks.view',
      'tasks.create',
      'tasks.view_calendar',
    ],
  },
  {
    name: 'bengali_sales_staff',
    labelBn: 'বাংলা বিক্রয় স্টাফ',
    description: 'বাংলায় বিক্রয় এন্ট্রি — রেট ছাড়া',
    keys: [
      'dashboard.view',
      'customers.view','customers.search','customers.view_contact',
      'sales.view','sales.create','sales.create_quick','sales.create_pending_rate',
      'tasks.view','tasks.create','tasks.view_calendar',
      // Language: Bengali entry + search
      'lang.view_bn','lang.search_bn','lang.entry_bn',
    ],
  },
  {
    name: 'english_sales_staff',
    labelBn: 'English Sales Staff',
    description: 'English-only sales entry — no rates',
    keys: [
      'dashboard.view',
      'customers.view','customers.search','customers.view_contact',
      'sales.view','sales.create','sales.create_quick','sales.create_pending_rate',
      'tasks.view','tasks.create','tasks.view_calendar',
      // Language: English entry + search
      'lang.view_en','lang.search_en','lang.entry_en',
    ],
  },
  {
    name: 'bilingual_sales_staff',
    labelBn: 'দ্বিভাষিক বিক্রয় স্টাফ',
    description: 'বাংলা ও English উভয়ে এন্ট্রি — রেট ছাড়া',
    keys: [
      'dashboard.view',
      'customers.view','customers.search','customers.view_contact',
      'sales.view','sales.create','sales.create_quick','sales.create_pending_rate',
      'tasks.view','tasks.create','tasks.view_calendar',
      // Language: both
      'lang.view_bn','lang.view_en','lang.view_both',
      'lang.search_bn','lang.search_en',
      'lang.entry_bn','lang.entry_en','lang.entry_both',
      'lang.self_switch',
    ],
  },
]

// Financial permission keys that must be LOCKED for Sales Entry Only staff.
// This list mirrors the database-level guard in migration 017.
export const SALES_ENTRY_ONLY_LOCKED_KEYS: string[] = [
  'sales.view_rate', 'sales.override_rate', 'sales.set_discount', 'sales.view_discount',
  'sales.direct_post', 'sales.finalize_rate',
  'collections.view', 'collections.create_cash', 'collections.create_advance',
  'collections.create_partial', 'collections.allocate_payment',
  'collections.direct_post',
  'cheques.view', 'cheques.receive', 'cheques.view_details', 'cheques.direct_post',
  'cashbook.view', 'cashbook.create', 'cashbook.edit',
  'cashbook.view_balance', 'cashbook.view_rate',
  'cashbook.print_voucher', 'cashbook.export',
  'customers.view_outstanding', 'customers.view_advances',
  'customers.set_credit_limit', 'customers.set_opening_balance',
  'customers.view_ledger',
  'reports.daily_statement', 'reports.sales_report', 'reports.collection_report',
  'reports.outstanding_report', 'reports.cheque_report',
  'reports.party_ledger', 'reports.cashbook_report',
  'reports.export_pdf', 'reports.export_excel',
  'master_data.manage_rates',
]
