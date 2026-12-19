-- Limpieza de avisos de Security y Performance Advisors de Supabase para Redeco.
-- Migración idempotente: ejecutar manualmente en el SQL Editor de Supabase (redecos-db).
-- Resuelve:
--   - Security: revoca EXECUTE en public.rls_auto_enable() para PUBLIC, anon y authenticated.
--   - Performance: elimina políticas legacy duplicadas en account_deletion_requests,
--     envuelve auth.uid()/auth.jwt() en (select ...) (auth_rls_initplan) y evita
--     solapamiento de políticas SELECT en authenticated (multiple_permissive_policies).

BEGIN;

-- 1. Revocar EXECUTE en public.rls_auto_enable() de PUBLIC, anon y authenticated
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- 2. Eliminar políticas legacy duplicadas / rotas en public.account_deletion_requests
DROP POLICY IF EXISTS "Admins have full access to deletion requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Users can view their own deletion requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Users can insert their own deletion requests" ON public.account_deletion_requests;

-- 3. Optimizar políticas RLS con (select auth.uid()) / (select auth.jwt()) y evitar solapamiento SELECT en authenticated
DROP POLICY IF EXISTS "Los usuarios pueden ver su propio perfil" ON public.profiles;
CREATE POLICY "Los usuarios pueden ver su propio perfil"
  ON public.profiles FOR SELECT TO authenticated
  USING ((select auth.uid()) = id);

DROP POLICY IF EXISTS "Users can view their own cards" ON public.user_cards;
CREATE POLICY "Users can view their own cards"
  ON public.user_cards FOR SELECT TO authenticated
  USING ((select auth.uid()) = profile_id);

DROP POLICY IF EXISTS "Users can read their own deletion requests" ON public.account_deletion_requests;
CREATE POLICY "Users can read their own deletion requests"
  ON public.account_deletion_requests FOR SELECT TO authenticated
  USING (
    (select auth.uid()) = profile_id
    OR UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN'
  );

DROP POLICY IF EXISTS "Allow admin to manage account_deletion_requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Allow admin to insert account_deletion_requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Allow admin to update account_deletion_requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Allow admin to delete account_deletion_requests" ON public.account_deletion_requests;
CREATE POLICY "Allow admin to insert account_deletion_requests"
  ON public.account_deletion_requests FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update account_deletion_requests"
  ON public.account_deletion_requests FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete account_deletion_requests"
  ON public.account_deletion_requests FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage buy_groups" ON public.buy_groups;
DROP POLICY IF EXISTS "Allow admin to insert buy_groups" ON public.buy_groups;
DROP POLICY IF EXISTS "Allow admin to update buy_groups" ON public.buy_groups;
DROP POLICY IF EXISTS "Allow admin to delete buy_groups" ON public.buy_groups;
CREATE POLICY "Allow admin to insert buy_groups"
  ON public.buy_groups FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update buy_groups"
  ON public.buy_groups FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete buy_groups"
  ON public.buy_groups FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow users to read their own group_orders" ON public.group_orders;
CREATE POLICY "Allow users to read their own group_orders"
  ON public.group_orders FOR SELECT TO authenticated
  USING (
    profile_id = (select auth.uid())
    OR UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN'
  );

DROP POLICY IF EXISTS "Allow admin to manage group_orders" ON public.group_orders;
DROP POLICY IF EXISTS "Allow admin to insert group_orders" ON public.group_orders;
DROP POLICY IF EXISTS "Allow admin to update group_orders" ON public.group_orders;
DROP POLICY IF EXISTS "Allow admin to delete group_orders" ON public.group_orders;
CREATE POLICY "Allow admin to insert group_orders"
  ON public.group_orders FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update group_orders"
  ON public.group_orders FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete group_orders"
  ON public.group_orders FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage categories" ON public.categories;
DROP POLICY IF EXISTS "Allow admin to insert categories" ON public.categories;
DROP POLICY IF EXISTS "Allow admin to update categories" ON public.categories;
DROP POLICY IF EXISTS "Allow admin to delete categories" ON public.categories;
CREATE POLICY "Allow admin to insert categories"
  ON public.categories FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update categories"
  ON public.categories FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete categories"
  ON public.categories FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage nodos" ON public.nodos;
DROP POLICY IF EXISTS "Allow admin to insert nodos" ON public.nodos;
DROP POLICY IF EXISTS "Allow admin to update nodos" ON public.nodos;
DROP POLICY IF EXISTS "Allow admin to delete nodos" ON public.nodos;
CREATE POLICY "Allow admin to insert nodos"
  ON public.nodos FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update nodos"
  ON public.nodos FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete nodos"
  ON public.nodos FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

DROP POLICY IF EXISTS "Allow admin to manage productos" ON public.productos;
DROP POLICY IF EXISTS "Allow admin to insert productos" ON public.productos;
DROP POLICY IF EXISTS "Allow admin to update productos" ON public.productos;
DROP POLICY IF EXISTS "Allow admin to delete productos" ON public.productos;
CREATE POLICY "Allow admin to insert productos"
  ON public.productos FOR INSERT TO authenticated
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to update productos"
  ON public.productos FOR UPDATE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN')
  WITH CHECK (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');
CREATE POLICY "Allow admin to delete productos"
  ON public.productos FOR DELETE TO authenticated
  USING (UPPER(COALESCE(((select auth.jwt()) -> 'app_metadata' ->> 'role'), '')) = 'ADMIN');

COMMIT;
