-- 022_fix_my_sales_approval_status.sql
-- Fix fn_get_my_sales_operational to derive approval_status from
-- transactions.status (the approval workflow column) instead of rate_status.
--
-- Before: 'confirmed' rate_status → approved (wrong after migration 021)
-- After:  'posted' status → approved | 'cancelled' → rejected | else → pending

CREATE OR REPLACE FUNCTION fn_get_my_sales_operational(
    p_limit     int     DEFAULT 50,
    p_offset    int     DEFAULT 0,
    p_date_from date    DEFAULT NULL,
    p_date_to   date    DEFAULT NULL,
    p_party_id  uuid    DEFAULT NULL,
    p_status    text    DEFAULT NULL
)
RETURNS TABLE (
    id              uuid,
    entry_date      date,
    reference       text,
    party_id        uuid,
    party_name      text,
    party_phone     text,
    party_address   text,
    product_id      uuid,
    product_name    text,
    product_code    text,
    product_size    text,
    product_type    text,
    qty_out_kg      numeric,
    bundle_count    integer,
    description     text,
    created_at      timestamptz,
    submission_status text,
    approval_status text,
    can_edit        boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        t.id,
        t.entry_date,
        t.reference,
        t.party_id,
        p.name        AS party_name,
        p.phone       AS party_phone,
        p.address     AS party_address,
        t.product_id,
        pr.name       AS product_name,
        pr.code       AS product_code,
        pr.size       AS product_size,
        pr.type       AS product_type,
        t.qty_out_kg,
        t.bundle_count,
        t.description,
        t.created_at,
        'submitted'::text AS submission_status,
        -- Derive from transaction status (approval workflow)
        CASE
            WHEN COALESCE(t.status, 'posted') = 'posted'    THEN 'approved'
            WHEN COALESCE(t.status, 'posted') = 'cancelled' THEN 'rejected'
            ELSE 'pending'
        END AS approval_status,
        -- Can only re-edit while still pending approval
        (COALESCE(t.status, 'posted') = 'pending_approval')::boolean AS can_edit
    FROM transactions t
    LEFT JOIN parties       p  ON p.id  = t.party_id
    LEFT JOIN products      pr ON pr.id = t.product_id
    WHERE
        t.created_by  = auth.uid()
        AND t.entry_type   = 'sale'
        AND t.is_deleted   = false
        AND (p_date_from IS NULL OR t.entry_date >= p_date_from)
        AND (p_date_to   IS NULL OR t.entry_date <= p_date_to)
        AND (p_party_id  IS NULL OR t.party_id    = p_party_id)
        AND (p_status    IS NULL OR
             CASE
                 WHEN COALESCE(t.status, 'posted') = 'posted'    THEN 'approved'
                 WHEN COALESCE(t.status, 'posted') = 'cancelled' THEN 'rejected'
                 ELSE 'pending'
             END = p_status)
    ORDER BY t.created_at DESC
    LIMIT  p_limit
    OFFSET p_offset
$$;

GRANT EXECUTE ON FUNCTION fn_get_my_sales_operational TO authenticated;
