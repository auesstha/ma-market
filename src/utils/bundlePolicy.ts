/**
 * bundlePolicy.ts — Authoritative wire-size-based bundle weight policy.
 *
 * Sizes 8–16  → 50 KG mandatory bundle
 * Sizes 18, 22, 24, 25 → 25 KG mandatory bundle
 *
 * This is the SINGLE source of truth for bundle weight.
 * Both the frontend and backend (DB trigger) enforce this same rule.
 * The frontend must never override the backend; the backend rejects
 * any new sale INSERT whose bundle_count × mandatory_kg ≠ qty_out_kg.
 */

export type BundleKg = 25 | 50

/** Mapping of wire gauge (integer SWG/mm) → mandatory bundle KG */
const FIXED_BUNDLE_WEIGHT_BY_SIZE: Record<number, BundleKg> = {
  8:  50,
  9:  50,
  10: 50,
  11: 50,
  12: 50,
  13: 50,
  14: 50,
  15: 50,
  16: 50,
  18: 25,
  22: 25,
  24: 25,
  25: 25,
}

/**
 * Normalize a product size string to an integer wire gauge.
 * Handles Bengali digits (০১২৩৪৫৬৭৮৯), leading text ("10SWG", "SWG10"),
 * fractional parts are stripped.
 */
export function normalizeSizeToInt(size: string | null | undefined): number | null {
  if (!size) return null
  // Convert Bengali digits → ASCII
  const ascii = size.replace(/[০১২৩৪৫৬৭৮৯]/g, d =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  )
  // Extract leading integer
  const m = ascii.match(/(\d+)/)
  if (!m) return null
  return parseInt(m[1], 10)
}

/**
 * Get the mandatory bundle KG for a product's size string.
 * Returns null when the size is not in the fixed-bundle policy
 * (product is not a covered wire gauge — no restriction applies).
 */
export function getMandatoryBundleKg(size: string | null | undefined): BundleKg | null {
  const n = normalizeSizeToInt(size)
  if (n === null) return null
  return FIXED_BUNDLE_WEIGHT_BY_SIZE[n] ?? null
}

/**
 * Convenience: returns the bundle KG to use for a given size,
 * falling back to the provided default when size is uncovered.
 */
export function getEffectiveBundleKg(
  size: string | null | undefined,
  fallback: BundleKg = 50
): BundleKg {
  return getMandatoryBundleKg(size) ?? fallback
}

/** True when the size is in the 50 KG mandatory group */
export function is50KgGroup(size: string | null | undefined): boolean {
  return getMandatoryBundleKg(size) === 50
}

/** True when the size is in the 25 KG mandatory group */
export function is25KgGroup(size: string | null | undefined): boolean {
  return getMandatoryBundleKg(size) === 25
}

/**
 * Validate a proposed new-sale line.
 * Returns an error string on failure, null on success.
 * Historical records (is_historical=true) skip the bundle-weight check.
 */
export function validateBundleLine(opts: {
  size:        string | null | undefined
  bundleCount: number
  qtyKg:       number
  is_historical?: boolean
}): string | null {
  const { size, bundleCount, qtyKg, is_historical } = opts
  if (is_historical) return null

  if (!Number.isInteger(bundleCount) || bundleCount <= 0) {
    return 'বান্ডেল সংখ্যা অবশ্যই ধনাত্মক পূর্ণসংখ্যা হতে হবে'
  }
  if (qtyKg <= 0) {
    return 'পরিমাণ অবশ্যই শূন্যের বেশি হতে হবে'
  }

  const mandatory = getMandatoryBundleKg(size)
  if (mandatory !== null) {
    const expected = bundleCount * mandatory
    if (Math.abs(qtyKg - expected) > 0.001) {
      return `সাইজ ${size} পণ্যের জন্য প্রতি বান্ডেল ${mandatory} KG — ${bundleCount} বান্ডেল = ${expected} KG হওয়া উচিত`
    }
  }
  return null
}

/** Human-readable Bengali label for bundle basis */
export function bundleLabel(kg: BundleKg): string {
  return kg === 50 ? '৫০ KG হন্তর' : '২৫ KG হন্তর'
}
