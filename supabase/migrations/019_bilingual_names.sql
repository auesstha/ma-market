-- =============================================================================
-- Migration 019: Bengali and English Dual-Language Name System
-- =============================================================================
-- Adds name_bn / name_en columns to parties and products tables.
-- Adds assigned_entry_language to profiles.
-- Creates bilingual search helper functions.
-- Historical data: original name column untouched — preserved as-is.
-- Idempotent: safe to re-run.
-- =============================================================================

-- ── 1. Bilingual name columns on parties ─────────────────────────────────────

ALTER TABLE parties
    ADD COLUMN IF NOT EXISTS name_bn  text,
    ADD COLUMN IF NOT EXISTS name_en  text;

-- Back-fill: seed name_bn from existing name column (preserves all history)
UPDATE parties
    SET name_bn = name
    WHERE name_bn IS NULL;

-- Trigram/ILIKE-friendly indexes for bilingual search
CREATE INDEX IF NOT EXISTS idx_parties_name_bn ON parties USING gin(name_bn gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_parties_name_en ON parties USING gin(name_en gin_trgm_ops);

-- ── 2. Bilingual name columns on products ────────────────────────────────────

ALTER TABLE products
    ADD COLUMN IF NOT EXISTS name_bn  text,
    ADD COLUMN IF NOT EXISTS name_en  text;

UPDATE products
    SET name_bn = name
    WHERE name_bn IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_name_bn ON products USING gin(name_bn gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_name_en ON products USING gin(name_en gin_trgm_ops);

-- ── 3. assigned_entry_language on profiles ───────────────────────────────────
-- Values: 'bn' | 'en' | 'both'
-- NULL = not configured (defaults to 'bn' in app logic for safety)

ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS assigned_entry_language text
        CHECK (assigned_entry_language IN ('bn','en','both'));

-- ── 4. Trigram extension (safe if already enabled) ───────────────────────────

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── 5. Helper: normalize Bengali digits to ASCII for numeric comparison ───────

CREATE OR REPLACE FUNCTION fn_normalize_bn_digits(p_text text)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = public AS $$
    SELECT translate(
        p_text,
        '০১২৩৪৫৬৭৮৯',
        '0123456789'
    )
$$;

-- ── 6. Bilingual party search RPC ─────────────────────────────────────────────
-- Returns parties searchable by both name_bn and name_en.
-- lang parameter: 'bn' | 'en' | 'both'
-- Financial fields (opening_due, credit_limit) stripped for restricted staff
-- (enforced by calling application via isSalesEntryOnly check on frontend +
--  RLS on direct table access — this RPC returns operational fields only).

CREATE OR REPLACE FUNCTION fn_search_parties_bilingual(
    p_query  text,
    p_type   text    DEFAULT 'customer',
    p_lang   text    DEFAULT 'both',
    p_limit  integer DEFAULT 30
)
RETURNS TABLE (
    id      uuid,
    name    text,
    name_bn text,
    name_en text,
    phone   text,
    address text,
    status  text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        id,
        name,
        name_bn,
        name_en,
        phone,
        address,
        status
    FROM parties
    WHERE
        status = 'active'
        AND type = p_type
        AND (
            p_query IS NULL
            OR p_query = ''
            OR (p_lang IN ('bn','both') AND name_bn ILIKE '%' || p_query || '%')
            OR (p_lang IN ('en','both') AND name_en ILIKE '%' || fn_normalize_bn_digits(p_query) || '%')
            OR name ILIKE '%' || p_query || '%'
            OR phone ILIKE '%' || p_query || '%'
        )
    ORDER BY
        CASE
            WHEN name_bn ILIKE p_query || '%' THEN 0
            WHEN name_en ILIKE p_query || '%' THEN 1
            ELSE 2
        END,
        name_bn
    LIMIT p_limit
$$;

-- ── 7. Bilingual product search RPC ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_search_products_bilingual(
    p_query  text,
    p_lang   text    DEFAULT 'both',
    p_limit  integer DEFAULT 50
)
RETURNS TABLE (
    id      uuid,
    code    text,
    name    text,
    name_bn text,
    name_en text,
    size    text,
    type    text,
    status  text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        id,
        code,
        name,
        name_bn,
        name_en,
        size,
        type,
        status
    FROM products
    WHERE
        status = 'active'
        AND (
            p_query IS NULL
            OR p_query = ''
            OR (p_lang IN ('bn','both') AND name_bn ILIKE '%' || p_query || '%')
            OR (p_lang IN ('en','both') AND name_en ILIKE '%' || fn_normalize_bn_digits(p_query) || '%')
            OR code ILIKE '%' || p_query || '%'
            OR size ILIKE '%' || fn_normalize_bn_digits(p_query) || '%'
        )
    ORDER BY
        CASE
            WHEN name_bn ILIKE p_query || '%' THEN 0
            WHEN name_en ILIKE p_query || '%' THEN 1
            WHEN size = fn_normalize_bn_digits(p_query) THEN 2
            ELSE 3
        END,
        name_bn
    LIMIT p_limit
$$;

-- ── 8. Grants ─────────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION fn_normalize_bn_digits(text)           TO authenticated;
GRANT EXECUTE ON FUNCTION fn_search_parties_bilingual(text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_search_products_bilingual(text, text, integer)      TO authenticated;
