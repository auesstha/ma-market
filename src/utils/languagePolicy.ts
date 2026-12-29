/**
 * languagePolicy.ts — Bilingual name resolution for MA Market.
 *
 * Entry language modes:
 *   'bn'   — Bengali only
 *   'en'   — English only
 *   'both' — Bilingual display
 *
 * Rules:
 * - Language mode is assigned by Admin/Super Admin per user (profiles.assigned_entry_language).
 * - If not set, defaults to 'bn' (safe Bengali-first fallback).
 * - Language switching requires the 'lang.self_switch' grant.
 * - Changing language never changes IDs, quantities, rates or financial amounts.
 */

export type EntryLanguage = 'bn' | 'en' | 'both'

/** Normalize Bengali digits to ASCII for numeric comparisons */
export function normalizeBnDigits(text: string): string {
  return text.replace(/[০১২৩৪৫৬৭৮৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
}

/** Normalize text for case-insensitive search */
export function normalizeSearchText(text: string): string {
  return normalizeBnDigits(text.trim()).toLowerCase()
}

interface BilingualRecord {
  name?:    string | null
  name_bn?: string | null
  name_en?: string | null
}

/**
 * Resolve the display name for a bilingual record based on the current language mode.
 * Falls back to whichever name is available to prevent blank display.
 */
export function resolveName(
  record: BilingualRecord,
  lang: EntryLanguage = 'bn'
): string {
  const bn = record.name_bn || record.name || ''
  const en = record.name_en || record.name || ''

  if (lang === 'en')   return en  || bn
  if (lang === 'both') return bn && en && bn !== en ? `${bn} / ${en}` : (bn || en)
  return bn || en  // 'bn' — Bengali first
}

/**
 * Resolve a compact option label for dropdowns.
 * 'both' shows "Bengali / English" on separate lines via the separator.
 */
export function resolveOptionLabel(
  record: BilingualRecord,
  lang: EntryLanguage = 'bn'
): string {
  if (lang === 'both') {
    const bn = record.name_bn || record.name || ''
    const en = record.name_en || ''
    if (bn && en && bn !== en) return `${bn}  |  ${en}`
  }
  return resolveName(record, lang)
}

/** True when the user may search using Bengali names */
export function canSearchBn(lang: EntryLanguage): boolean {
  return lang === 'bn' || lang === 'both'
}

/** True when the user may search using English names */
export function canSearchEn(lang: EntryLanguage): boolean {
  return lang === 'en' || lang === 'both'
}

/** Derive the search language param for the bilingual RPC */
export function searchLangParam(lang: EntryLanguage): string {
  return lang  // 'bn' | 'en' | 'both' match RPC expectations exactly
}

/** Label for the language badge shown in the UI */
export function languageLabel(lang: EntryLanguage): string {
  if (lang === 'bn')   return 'বাংলা'
  if (lang === 'en')   return 'English'
  return 'বাংলা + English'
}
