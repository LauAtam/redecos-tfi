-- Seed reproducible e idempotente para desarrollo local en Redeco (Supabase CLI + Docker).
-- Contraseña de todos los usuarios seed: Redeco123!
-- Nota: los emails siguen el formato test_payer_<dígitos>@testuser.com requerido por la API
-- de Customers/Cards de Mercado Pago en entorno de prueba.

-- 1. Nodos de retiro (Córdoba)
INSERT INTO public.nodos (id, name, address, manager_name, latitude, longitude)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Nodo Centro', 'Av. Colón 250, Córdoba', 'Nora Gómez', -31.413500, -64.184000),
  ('11111111-1111-4111-8111-111111111102', 'Nodo Norte', 'Av. Rafael Núñez 4100, Córdoba', 'Luis Pereyra', -31.366200, -64.234500)
ON CONFLICT (id) DO NOTHING;

-- 2. Categorías
INSERT INTO public.categories (id, name)
VALUES
  ('22222222-2222-4222-8222-222222222201', 'Almacén'),
  ('22222222-2222-4222-8222-222222222202', 'Limpieza'),
  ('22222222-2222-4222-8222-222222222203', 'Cuidado Personal')
ON CONFLICT (id) DO NOTHING;

-- 3. Productos con bultos chicos (2 o 3) para probar el ciclo completo rápidamente
INSERT INTO public.productos (id, name, description, price, retail_price, bulk_size, stock, category_id)
VALUES
  ('33333333-3333-4333-8333-333333333301', 'Yerba mate agroecológica 1 kg', 'Paquete de yerba suave elaborada con palo.', 3200.00, 4500.00, 2, 20, '22222222-2222-4222-8222-222222222201'),
  ('33333333-3333-4333-8333-333333333302', 'Aceite de girasol 900 ml', 'Botella de aceite puro de girasol primera presión.', 1850.00, 2600.00, 3, 24, '22222222-2222-4222-8222-222222222201'),
  ('33333333-3333-4333-8333-333333333303', 'Fideos secos tirabuzón 500 g', 'Pasta seca de trigo candeal en paquete individual.', 820.00, 1250.00, 2, 30, '22222222-2222-4222-8222-222222222201'),
  ('33333333-3333-4333-8333-333333333304', 'Jabón líquido ropa 3 L', 'Bidón concentrado para lavado en lavarropas.', 4900.00, 6900.00, 2, 16, '22222222-2222-4222-8222-222222222202'),
  ('33333333-3333-4333-8333-333333333305', 'Detergente biodegradable 750 ml', 'Fórmula desengrasante suave para manos.', 1400.00, 2100.00, 3, 18, '22222222-2222-4222-8222-222222222202'),
  ('33333333-3333-4333-8333-333333333306', 'Shampoo nutritivo 400 ml', 'Botella de uso diario para cabello normal.', 2400.00, 3600.00, 2, 14, '22222222-2222-4222-8222-222222222203')
ON CONFLICT (id) DO NOTHING;

-- 4. Usuarios pre-confirmados en auth.users + auth.identities + public.profiles
-- Todas las columnas token en auth.users se guardan como '' (nunca NULL) para evitar errores 500 en GoTrue.
DO $$
DECLARE
  u RECORD;
  v_password_hash TEXT := extensions.crypt('Redeco123!', extensions.gen_salt('bf'));
BEGIN
  FOR u IN
    SELECT *
    FROM (
      VALUES
        ('99999999-9999-4999-8999-999999999001'::uuid, 'test_payer_9001@testuser.com', 'Ada', 'Admin', 'ADMIN', '11111111-1111-4111-8111-111111111101'::uuid),
        ('99999999-9999-4999-8999-999999998001'::uuid, 'test_payer_8001@testuser.com', 'Nora', 'Nodo', 'NODO', '11111111-1111-4111-8111-111111111101'::uuid),
        ('99999999-9999-4999-8999-999999991001'::uuid, 'test_payer_1001@testuser.com', 'Ana', 'Vecina', 'CLIENTE', '11111111-1111-4111-8111-111111111101'::uuid),
        ('99999999-9999-4999-8999-999999991002'::uuid, 'test_payer_1002@testuser.com', 'Beto', 'Vecino', 'CLIENTE', '11111111-1111-4111-8111-111111111102'::uuid)
    ) AS t(id, email, first_name, last_name, role, default_node_id)
  LOOP
    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      confirmation_token,
      recovery_token,
      email_change,
      email_change_token_new,
      phone_change,
      phone_change_token,
      email_change_token_current,
      reauthentication_token,
      created_at,
      updated_at
    )
    VALUES (
      '00000000-0000-0000-0000-000000000000'::uuid,
      u.id,
      'authenticated',
      'authenticated',
      u.email,
      v_password_hash,
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('first_name', u.first_name, 'last_name', u.last_name),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      now(),
      now()
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO auth.identities (
      id,
      provider_id,
      user_id,
      identity_data,
      provider,
      last_sign_in_at,
      created_at,
      updated_at
    )
    VALUES (
      gen_random_uuid(),
      u.id::text,
      u.id,
      jsonb_build_object(
        'sub', u.id::text,
        'email', u.email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      now(),
      now(),
      now()
    )
    ON CONFLICT (provider_id, provider) DO NOTHING;

    INSERT INTO public.profiles (id, email, first_name, last_name, role, default_node_id)
    VALUES (u.id, u.email, u.first_name, u.last_name, u.role, u.default_node_id)
    ON CONFLICT (id) DO UPDATE
      SET email = EXCLUDED.email,
          first_name = EXCLUDED.first_name,
          last_name = EXCLUDED.last_name,
          role = EXCLUDED.role,
          default_node_id = EXCLUDED.default_node_id;
  END LOOP;
END
$$;
