-- Reconciliación idempotente del esquema para Supabase CLI local (`supabase start` / `supabase db reset`).
-- Incluye los objetos creados en migraciones sin timestamp (`add_*.sql`) y desde el Dashboard
-- antes de `20261218000000_security_rls_indexes_hardening.sql`.

BEGIN;

GRANT USAGE ON SCHEMA public TO supabase_auth_admin;

-- buy_groups: expires_at y estados actuales
ALTER TABLE public.buy_groups
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ DEFAULT (CURRENT_DATE + TIME '23:59:59');

ALTER TABLE public.buy_groups DROP CONSTRAINT IF EXISTS check_buy_groups_status;
ALTER TABLE public.buy_groups
  ADD CONSTRAINT check_buy_groups_status
  CHECK (status IN ('OPEN', 'COMPLETED', 'PROCESSING_ORDER', 'SHIPPED', 'READY_FOR_PICKUP', 'FINALIZED', 'CANCELLED'));

-- group_orders: payment_intent_id y estados actuales
ALTER TABLE public.group_orders
  ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;

ALTER TABLE public.group_orders DROP CONSTRAINT IF EXISTS check_group_orders_status;
ALTER TABLE public.group_orders
  ADD CONSTRAINT check_group_orders_status
  CHECK (status IN ('PAYMENT_HELD', 'CONFIRMED', 'CANCELLED', 'PENDING', 'FINALIZED'));

-- profiles: customer_id y columnas OTP de retiro
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS customer_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS withdrawal_otp VARCHAR(64),
  ADD COLUMN IF NOT EXISTS withdrawal_otp_exp TIMESTAMPTZ;

-- productos: stock con check no negativo
ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS stock INTEGER DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'productos_stock_check'
  ) THEN
    ALTER TABLE public.productos
      ADD CONSTRAINT productos_stock_check CHECK (stock >= 0);
  END IF;
END
$$;

-- user_cards
CREATE TABLE IF NOT EXISTS public.user_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  card_id VARCHAR(255) NOT NULL,
  last_four VARCHAR(4) NOT NULL,
  brand VARCHAR(50) NOT NULL,
  expiration_mo INTEGER NOT NULL,
  expiration_yr INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.user_cards ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.user_cards TO anon, authenticated, service_role;

-- account_deletion_requests
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.account_deletion_requests TO anon, authenticated, service_role;

COMMIT;
