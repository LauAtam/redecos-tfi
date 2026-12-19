-- Redeco Database Security, Integrity & Performance Hardening Migration
-- Ejecutar manualmente sobre PostgreSQL / Supabase (SQL Editor) al migrar esta rama.
-- Idempotente y compatible con PostgreSQL 15/17+.

BEGIN;

-- 1. Ampliar columna withdrawal_otp para almacenar hash HMAC-SHA256 (64 chars hex) en lugar de PIN plano
ALTER TABLE public.profiles
  ALTER COLUMN withdrawal_otp TYPE VARCHAR(64);

-- 2. Eliminar políticas RLS permisivas que permitían bypass de pagos/estado vía PostgREST
DROP POLICY IF EXISTS "Allow insert access for buy_groups to all authenticated" ON public.buy_groups;
DROP POLICY IF EXISTS "Allow users to insert their own group_orders" ON public.group_orders;
DROP POLICY IF EXISTS "Allow users to update their own group_orders" ON public.group_orders;
DROP POLICY IF EXISTS "Users can manage their own cards" ON public.user_cards;

-- Solo lectura de sus propias tarjetas desde PostgREST; altas/bajas ocurren únicamente vía backend (Mercado Pago + Prisma)
DROP POLICY IF EXISTS "Users can view their own cards" ON public.user_cards;
CREATE POLICY "Users can view their own cards"
  ON public.user_cards
  FOR SELECT
  TO authenticated
  USING (auth.uid() = profile_id);

-- 3. Corregir políticas de ADMIN ('admin' en minúscula -> 'ADMIN' en mayúscula)
DROP POLICY IF EXISTS "Allow admin to manage buy_groups" ON public.buy_groups;
CREATE POLICY "Allow admin to manage buy_groups"
  ON public.buy_groups
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage group_orders" ON public.group_orders;
CREATE POLICY "Allow admin to manage group_orders"
  ON public.group_orders
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage nodos" ON public.nodos;
CREATE POLICY "Allow admin to manage nodos"
  ON public.nodos
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage productos" ON public.productos;
CREATE POLICY "Allow admin to manage productos"
  ON public.productos
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow users to read their own group_orders" ON public.group_orders;
CREATE POLICY "Allow users to read their own group_orders"
  ON public.group_orders
  FOR SELECT
  TO authenticated
  USING (
    profile_id = auth.uid()
    OR UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN'
  );

-- 4. Políticas faltantes en categories y account_deletion_requests
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access for categories" ON public.categories;
CREATE POLICY "Allow public read access for categories"
  ON public.categories
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow admin to manage categories" ON public.categories;
CREATE POLICY "Allow admin to manage categories"
  ON public.categories
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own deletion requests" ON public.account_deletion_requests;
CREATE POLICY "Users can read their own deletion requests"
  ON public.account_deletion_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = profile_id);

DROP POLICY IF EXISTS "Allow admin to manage account_deletion_requests" ON public.account_deletion_requests;
CREATE POLICY "Allow admin to manage account_deletion_requests"
  ON public.account_deletion_requests
  FOR ALL
  TO authenticated
  USING (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

-- 5. Endurecer funciones SECURITY DEFINER (search_path fijo + revocar ejecución pública)
ALTER FUNCTION public.custom_access_token_hook(jsonb) SET search_path = '';
REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;

ALTER FUNCTION public.handle_deleted_user() SET search_path = '';
REVOKE ALL ON FUNCTION public.handle_deleted_user() FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.handle_new_user() SET search_path = '';
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 6. Sincronizar restricción CHECK de group_orders para incluir el estado FINALIZED
ALTER TABLE public.group_orders DROP CONSTRAINT IF EXISTS check_group_orders_status;
ALTER TABLE public.group_orders
  ADD CONSTRAINT check_group_orders_status
  CHECK (status IN ('PAYMENT_HELD', 'CONFIRMED', 'CANCELLED', 'PENDING', 'FINALIZED'));

-- 7. Índices B-tree faltantes para queries de expiración, limpieza cron, catálogo y dashboard
CREATE INDEX IF NOT EXISTS idx_buy_groups_status_expires_at
  ON public.buy_groups USING btree (status, expires_at);

CREATE INDEX IF NOT EXISTS idx_buy_groups_product_id
  ON public.buy_groups USING btree (product_id);

CREATE INDEX IF NOT EXISTS idx_group_orders_profile_id_status
  ON public.group_orders USING btree (profile_id, status);

CREATE INDEX IF NOT EXISTS idx_group_orders_status_created_at
  ON public.group_orders USING btree (status, created_at);

CREATE INDEX IF NOT EXISTS idx_productos_category_id
  ON public.productos USING btree (category_id);

CREATE INDEX IF NOT EXISTS idx_profiles_default_node_id
  ON public.profiles USING btree (default_node_id);

CREATE INDEX IF NOT EXISTS idx_user_cards_profile_id
  ON public.user_cards USING btree (profile_id);

CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_profile_status
  ON public.account_deletion_requests USING btree (profile_id, status);

COMMIT;
