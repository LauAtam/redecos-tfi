import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaNodesRepository } from '../src/nodes/infrastructure/prisma-nodes.repository';
import { PrismaBuyGroupsRepository } from '../src/buy-groups/infrastructure/prisma-buy-groups.repository';
import { MercadoPagoService } from '../src/buy-groups/infrastructure/mercado-pago.service';
import { JoinGroupDto } from '../src/buy-groups/dto/join-group.dto';

const DEFAULT_TEST_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:5439/redeco_test';
const MIGRATIONS_DIR = path.resolve(__dirname, '../../supabase/migrations');

// Strict chronological/dependency order matching the historical Supabase schema lifecycle.
const MIGRATION_ORDER = [
  '20260501000000_baseline.sql',
  'add_buy_group_fields.sql',
  'add_saved_cards.sql',
  'add_stock_to_productos.sql',
  '20260621120000_remove_fk_add_triggers.sql',
  '20260701000000_reconcile_schema_for_local_cli.sql',
  '20261218000000_security_rls_indexes_hardening.sql',
  '20261219000000_rls_advisor_cleanup.sql',
] as const;

const EXPECTED_HARDENING_INDEXES = [
  'idx_buy_groups_status_expires_at',
  'idx_buy_groups_product_id',
  'idx_group_orders_profile_id_status',
  'idx_group_orders_status_created_at',
  'idx_productos_category_id',
  'idx_profiles_default_node_id',
  'idx_user_cards_profile_id',
  'idx_account_deletion_requests_profile_status',
] as const;

type SimulatedRole = 'anon' | 'authenticated' | 'supabase_auth_admin';

interface JwtClaimsPayload {
  sub?: string;
  role?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

class RollbackTransactionSignal extends Error {
  constructor() {
    super('INTENTIONAL_TEST_ROLLBACK');
    this.name = 'RollbackTransactionSignal';
  }
}

const ALLOWED_DB_PROTOCOLS = new Set(['postgres:', 'postgresql:']);
const ALLOWED_LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertSafeLocalDatabaseUrl(...urls: Array<string | undefined>): void {
  for (const rawUrl of urls) {
    if (!rawUrl) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error(
        'HARD SAFETY STOP: Integration test database URL is invalid.',
      );
    }

    if (!ALLOWED_DB_PROTOCOLS.has(parsed.protocol)) {
      throw new Error(
        `HARD SAFETY STOP: Integration test database URL must use postgres: or postgresql: (got "${parsed.protocol}").`,
      );
    }

    if (!ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(
        `HARD SAFETY STOP: Integration tests must only run against a loopback database host (got "${parsed.hostname}").`,
      );
    }

    for (const [rawKey] of parsed.searchParams.entries()) {
      const normalizedKey = rawKey.toLowerCase();
      if (normalizedKey === 'host' || normalizedKey === 'hostaddr') {
        throw new Error(
          `HARD SAFETY STOP: Integration test database URL must not specify "${rawKey}" query parameter override.`,
        );
      }
    }
  }
}

// Fail closed at module evaluation time before any Prisma client or test hook can run.
assertSafeLocalDatabaseUrl(process.env.DATABASE_URL, process.env.DIRECT_URL);
const TEST_DB_URL = process.env.DATABASE_URL || DEFAULT_TEST_DB_URL;
assertSafeLocalDatabaseUrl(TEST_DB_URL);

function stripSqlComments(sql: string): string {
  let result = '';
  let i = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let dollarTag: string | null = null;
  let blockCommentDepth = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        result += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
      } else {
        result += ch;
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      result += ch;
      if (ch === "'" && next === "'") {
        result += next;
        i += 2;
      } else if (ch === "'") {
        inSingleQuote = false;
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }

    if (inDoubleQuote) {
      result += ch;
      if (ch === '"' && next === '"') {
        result += next;
        i += 2;
      } else if (ch === '"') {
        inDoubleQuote = false;
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      result += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      result += ch;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const tagMatch = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        result += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    result += ch;
    i += 1;
  }

  return result;
}

/**
 * Splits a SQL script into individual statements while respecting single quotes,
 * double-quoted identifiers, SQL comments, and dollar-quoted function/DO bodies.
 */
function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let start = 0;
  let i = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let dollarTag: string | null = null;
  let blockCommentDepth = 0;

  const pushIfNonEmpty = (endIdx: number) => {
    const raw = sql.slice(start, endIdx).trim();
    if (raw && stripSqlComments(raw).trim().length > 0) {
      statements.push(raw);
    }
  };

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
      } else {
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
      } else if (ch === "'") {
        inSingleQuote = false;
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }

    if (inDoubleQuote) {
      if (ch === '"' && next === '"') {
        i += 2;
      } else if (ch === '"') {
        inDoubleQuote = false;
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const tagMatch = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        i += dollarTag.length;
        continue;
      }
    }

    if (ch === ';') {
      pushIfNonEmpty(i);
      start = i + 1;
    }

    i += 1;
  }

  pushIfNonEmpty(sql.length);
  return statements;
}

function shouldSkipMigrationStatement(fileName: string, statement: string): boolean {
  const normalized = stripSqlComments(statement).replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return true;
  }

  // Run each DDL statement cleanly outside script-level transaction wrappers.
  if (/^(BEGIN|COMMIT)(\s+TRANSACTION|\s+WORK)?$/i.test(normalized)) {
    return true;
  }

  if (fileName === '20260501000000_baseline.sql') {
    // Stock postgres:17-alpine does not ship Supabase's supabase_vault extension.
    if (/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"?supabase_vault"?/i.test(normalized)) {
      return true;
    }
    // Keep search_path intact on pooled Prisma connections (unqualified raw SQL queries expect public).
    if (/SELECT\s+pg_catalog\.set_config\(\s*'search_path'\s*,\s*''\s*,\s*false\s*\)/i.test(normalized)) {
      return true;
    }
    // Avoid disabling row_security on pooled sessions where RLS checks must fail/filter normally.
    if (/^SET\s+row_security\s*=\s*off$/i.test(normalized)) {
      return true;
    }
  }

  return false;
}

async function execSqlScript(
  client: PrismaClient,
  label: string,
  sql: string,
  fileName = label,
): Promise<void> {
  const statements = splitSqlStatements(sql);
  for (let idx = 0; idx < statements.length; idx += 1) {
    const stmt = statements[idx];
    if (shouldSkipMigrationStatement(fileName, stmt)) {
      continue;
    }
    try {
      await client.$executeRawUnsafe(stmt);
    } catch (error) {
      const snippet = stmt.replace(/\s+/g, ' ').slice(0, 220);
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `SQL execution failed in ${label} at statement #${idx + 1}: ${snippet}\nCause: ${message}`,
      );
    }
  }
}

function getMockClaims(overrides?: JwtClaimsPayload): string {
  return JSON.stringify({
    role: 'authenticated',
    app_metadata: { role: 'CLIENTE' },
    ...overrides,
  });
}

function getMockJoinGroupDto(overrides?: Partial<JoinGroupDto>): JoinGroupDto {
  return {
    productId: crypto.randomUUID(),
    nodeId: crypto.randomUUID(),
    quantity: 1,
    paymentToken: 'test_card_token',
    paymentMethodId: 'visa',
    cardholderEmail: 'vecino@redeco.test',
    ...overrides,
  };
}

function getMockMercadoPagoService() {
  return {
    createPreauthorizedPayment: jest.fn(),
    capturePayment: jest.fn(),
    cancelPayment: jest.fn().mockResolvedValue(true),
    refundPayment: jest.fn().mockResolvedValue(true),
    getPaymentStatus: jest.fn().mockResolvedValue(null),
  };
}

function getMockEventEmitter() {
  return {
    emit: jest.fn(),
  };
}

function extractPgErrorText(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return `${error.code} ${error.message} ${JSON.stringify(error.meta ?? {})}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('Supabase PostgreSQL 17 Integration (E2E)', () => {
  let prisma: PrismaClient;
  let nodesRepo: PrismaNodesRepository;
  let buyGroupsRepo: PrismaBuyGroupsRepository;
  let mockMercadoPago: ReturnType<typeof getMockMercadoPagoService>;
  let mockEventEmitter: ReturnType<typeof getMockEventEmitter>;

  // Deterministic fixture IDs created fresh on every run.
  const ids = {
    userA: crypto.randomUUID(),
    userB: crypto.randomUUID(),
    coordinator: crypto.randomUUID(),
    admin: crypto.randomUUID(),
    otpClient: crypto.randomUUID(),
    categoryA: crypto.randomUUID(),
    nodeA: crypto.randomUUID(),
    nodeB: crypto.randomUUID(),
    productCatalog: crypto.randomUUID(),
    productOtp: crypto.randomUUID(),
    productHappyFlow: crypto.randomUUID(),
    productOutOfStockRollback: crypto.randomUUID(),
    productPreCaptureOutOfStock: crypto.randomUUID(),
    cardA: crypto.randomUUID(),
    cardB: crypto.randomUUID(),
    groupReady: crypto.randomUUID(),
    groupOpenNodeB: crypto.randomUUID(),
    groupOtp: crypto.randomUUID(),
    orderA: crypto.randomUUID(),
    orderB: crypto.randomUUID(),
    orderOtp: crypto.randomUUID(),
    deletionA: crypto.randomUUID(),
    deletionB: crypto.randomUUID(),
  };

  async function runRolledBackAsRole<T>(
    role: SimulatedRole,
    claimsJson: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    let captured!: T;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('request.jwt.claims', ${claimsJson}, true)`;
        await tx.$executeRawUnsafe('SET LOCAL row_security = on');
        if (role === 'anon') {
          await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
        } else if (role === 'authenticated') {
          await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
        } else {
          await tx.$executeRawUnsafe('SET LOCAL ROLE supabase_auth_admin');
        }
        captured = await fn(tx);
        throw new RollbackTransactionSignal();
      });
    } catch (error) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
    return captured;
  }

  async function expectRlsInsertDenied(
    role: SimulatedRole,
    claimsJson: string,
    sql: string,
    ...params: unknown[]
  ): Promise<void> {
    let caughtError: unknown = null;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('request.jwt.claims', ${claimsJson}, true)`;
        await tx.$executeRawUnsafe('SET LOCAL row_security = on');
        if (role === 'anon') {
          await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
        } else if (role === 'authenticated') {
          await tx.$executeRawUnsafe('SET LOCAL ROLE authenticated');
        } else {
          await tx.$executeRawUnsafe('SET LOCAL ROLE supabase_auth_admin');
        }
        await tx.$executeRawUnsafe(sql, ...params);
        throw new RollbackTransactionSignal();
      });
    } catch (error) {
      if (error instanceof RollbackTransactionSignal) {
        throw new Error(`Expected RLS insert denial, but SQL succeeded: ${sql}`);
      }
      caughtError = error;
    }

    expect(extractPgErrorText(caughtError)).toMatch(/42501|row-level security/i);
  }

  async function expectRowCountZeroOnRoleMutation(
    role: SimulatedRole,
    claimsJson: string,
    sql: string,
    ...params: unknown[]
  ): Promise<void> {
    const affectedRows = await runRolledBackAsRole(role, claimsJson, (tx) =>
      tx.$executeRawUnsafe(sql, ...params),
    );
    expect(affectedRows).toBe(0);
  }

  async function seedBaselineFixtures(): Promise<void> {
    // Insert auth.users first so on_auth_user_created populates public.profiles automatically.
    await prisma.$executeRaw`
      INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
      VALUES
        (${ids.userA}::uuid, 'cliente-a@redeco.test', '{"first_name":"Ana","last_name":"Vecina","role":"ADMIN"}'::jsonb, '{}'::jsonb),
        (${ids.userB}::uuid, 'cliente-b@redeco.test', '{"first_name":"Beto","last_name":"Vecino"}'::jsonb, '{}'::jsonb),
        (${ids.coordinator}::uuid, 'nodo@redeco.test', '{"first_name":"Nora","last_name":"Nodo"}'::jsonb, '{"role":"NODO"}'::jsonb),
        (${ids.admin}::uuid, 'admin@redeco.test', '{"first_name":"Ada","last_name":"Admin"}'::jsonb, '{"role":"ADMIN"}'::jsonb),
        (${ids.otpClient}::uuid, 'otp-client@redeco.test', '{"first_name":"Oscar","last_name":"Retiro"}'::jsonb, '{}'::jsonb)
    `;

    await prisma.categories.create({
      data: { id: ids.categoryA, name: 'Almacén' },
    });

    await prisma.nodos.createMany({
      data: [
        { id: ids.nodeA, name: 'Nodo Centro', address: 'Av. Colón 100', manager_name: 'Nora' },
        { id: ids.nodeB, name: 'Nodo Norte', address: 'Av. Rafael Núñez 500', manager_name: 'Luis' },
      ],
    });

    await prisma.profiles.update({
      where: { id: ids.coordinator },
      data: { role: 'NODO', default_node_id: ids.nodeA },
    });
    await prisma.profiles.update({
      where: { id: ids.admin },
      data: { role: 'ADMIN' },
    });

    await prisma.productos.createMany({
      data: [
        {
          id: ids.productCatalog,
          name: 'Yerba Agroecológica 1kg',
          description: 'Bulto comunitario de yerba',
          price: 3500,
          retail_price: 4800,
          bulk_size: 2,
          stock: 10,
          category_id: ids.categoryA,
        },
        {
          id: ids.productOtp,
          name: 'Aceite de Oliva 500ml',
          price: 4200,
          bulk_size: 1,
          stock: 5,
          category_id: ids.categoryA,
        },
        {
          id: ids.productHappyFlow,
          name: 'Harina Orgánica 1kg',
          price: 1000,
          bulk_size: 2,
          stock: 3,
          category_id: ids.categoryA,
        },
        {
          id: ids.productOutOfStockRollback,
          name: 'Arroz Integral 1kg',
          price: 500,
          bulk_size: 2,
          stock: 1,
          category_id: ids.categoryA,
        },
        {
          id: ids.productPreCaptureOutOfStock,
          name: 'Lentejas 500g',
          price: 600,
          bulk_size: 2,
          stock: 1,
          category_id: ids.categoryA,
        },
      ],
    });

    await prisma.user_cards.createMany({
      data: [
        {
          id: ids.cardA,
          profile_id: ids.userA,
          card_id: 'card_tok_a',
          last_four: '4242',
          brand: 'visa',
          expiration_mo: 12,
          expiration_yr: 2030,
        },
        {
          id: ids.cardB,
          profile_id: ids.userB,
          card_id: 'card_tok_b',
          last_four: '5555',
          brand: 'master',
          expiration_mo: 11,
          expiration_yr: 2030,
        },
      ],
    });

    const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await prisma.buy_groups.createMany({
      data: [
        {
          id: ids.groupReady,
          product_id: ids.productCatalog,
          node_id: ids.nodeA,
          status: 'READY_FOR_PICKUP',
          target_size: 2,
          expires_at: futureExpiry,
        },
        {
          id: ids.groupOpenNodeB,
          product_id: ids.productCatalog,
          node_id: ids.nodeB,
          status: 'OPEN',
          target_size: 2,
          expires_at: futureExpiry,
        },
        {
          id: ids.groupOtp,
          product_id: ids.productOtp,
          node_id: ids.nodeA,
          status: 'READY_FOR_PICKUP',
          target_size: 1,
          expires_at: futureExpiry,
        },
      ],
    });

    await prisma.group_orders.createMany({
      data: [
        {
          id: ids.orderA,
          group_id: ids.groupReady,
          profile_id: ids.userA,
          quantity: 1,
          unit_price: 3500,
          status: 'CONFIRMED',
        },
        {
          id: ids.orderB,
          group_id: ids.groupReady,
          profile_id: ids.userB,
          quantity: 1,
          unit_price: 3500,
          status: 'CONFIRMED',
        },
        {
          id: ids.orderOtp,
          group_id: ids.groupOtp,
          profile_id: ids.otpClient,
          quantity: 1,
          unit_price: 4200,
          status: 'CONFIRMED',
        },
      ],
    });

    await prisma.account_deletion_requests.createMany({
      data: [
        { id: ids.deletionA, profile_id: ids.userA, reason: 'Mudanza', status: 'PENDING' },
        { id: ids.deletionB, profile_id: ids.userB, reason: 'Inactividad', status: 'PENDING' },
      ],
    });
  }

  beforeAll(async () => {
    assertSafeLocalDatabaseUrl(process.env.DATABASE_URL, process.env.DIRECT_URL, TEST_DB_URL);

    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.DIRECT_URL = TEST_DB_URL;

    prisma = new PrismaClient({
      datasources: {
        db: { url: TEST_DB_URL },
      },
    });
    await prisma.$connect();

    // 1. Reset schemas cleanly so the full migration chain replays deterministically.
    await execSqlScript(
      prisma,
      'schema-reset',
      `
        DROP SCHEMA IF EXISTS public CASCADE;
        DROP SCHEMA IF EXISTS auth CASCADE;
        DROP SCHEMA IF EXISTS extensions CASCADE;
        DROP SCHEMA IF EXISTS vault CASCADE;
        CREATE SCHEMA public;
        CREATE SCHEMA auth;
        CREATE SCHEMA extensions;
        CREATE SCHEMA vault;
      `,
    );

    // 2. Bootstrap Supabase-compatible roles, publication, auth.users table, and auth helper functions.
    await execSqlScript(
      prisma,
      'supabase-shim',
      `
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            CREATE ROLE anon NOLOGIN NOINHERIT;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            CREATE ROLE authenticated NOLOGIN NOINHERIT;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
            CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;
          END IF;
        END
        $$;

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
            CREATE PUBLICATION supabase_realtime;
          END IF;
        END
        $$;

        CREATE TABLE auth.users (
          id uuid PRIMARY KEY,
          email text,
          raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
          raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
          created_at timestamptz DEFAULT now()
        );

        CREATE OR REPLACE FUNCTION auth.jwt()
        RETURNS jsonb
        LANGUAGE sql
        STABLE
        AS $$
          SELECT coalesce(
            nullif(current_setting('request.jwt.claims', true), ''),
            '{}'
          )::jsonb;
        $$;

        CREATE OR REPLACE FUNCTION auth.uid()
        RETURNS uuid
        LANGUAGE sql
        STABLE
        AS $$
          SELECT NULLIF(
            coalesce(
              nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
              current_setting('request.jwt.claim.sub', true)
            ),
            ''
          )::uuid;
        $$;

        CREATE OR REPLACE FUNCTION auth.role()
        RETURNS text
        LANGUAGE sql
        STABLE
        AS $$
          SELECT coalesce(
            nullif(current_setting('request.jwt.claim.role', true), ''),
            nullif(auth.jwt() ->> 'role', ''),
            current_user::text
          );
        $$;

        GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, supabase_auth_admin;
        GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role, supabase_auth_admin;
        GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, supabase_auth_admin;
        GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role, supabase_auth_admin;
      `,
    );

    // 3. Replay all SQL migrations in exact order, adding the historical pre-hardening objects
    // (profiles.withdrawal_otp* and account_deletion_requests) right before 20261218000000.
    for (const fileName of MIGRATION_ORDER) {
      if (fileName === '20261218000000_security_rls_indexes_hardening.sql') {
        await execSqlScript(
          prisma,
          'pre-hardening-dashboard-objects-shim',
          `
            ALTER TABLE public.profiles
              ADD COLUMN IF NOT EXISTS withdrawal_otp VARCHAR(6),
              ADD COLUMN IF NOT EXISTS withdrawal_otp_exp TIMESTAMPTZ;

            CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
              id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
              profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
              reason text,
              status text NOT NULL DEFAULT 'PENDING',
              created_at timestamptz NOT NULL DEFAULT now()
            );
          `,
        );
      }

      const fullPath = path.join(MIGRATIONS_DIR, fileName);
      const sqlContent = fs.readFileSync(fullPath, 'utf8');
      await execSqlScript(prisma, fileName, sqlContent, fileName);
    }

    // Ensure session defaults on the pool remain clean for unqualified queries and RLS checks.
    await prisma.$executeRawUnsafe('SET row_security = on');
    await prisma.$executeRawUnsafe('SET search_path TO public, extensions');

    // 4. Wire repositories directly with mocked external services.
    mockMercadoPago = getMockMercadoPagoService();
    mockEventEmitter = getMockEventEmitter();
    nodesRepo = new PrismaNodesRepository(
      prisma as unknown as PrismaService,
      mockEventEmitter as unknown as EventEmitter2,
    );
    buyGroupsRepo = new PrismaBuyGroupsRepository(
      prisma as unknown as PrismaService,
      mockMercadoPago as unknown as MercadoPagoService,
      mockEventEmitter as unknown as EventEmitter2,
    );

    await seedBaselineFixtures();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockMercadoPago.cancelPayment.mockResolvedValue(true);
    mockMercadoPago.refundPayment.mockResolvedValue(true);
    mockMercadoPago.getPaymentStatus.mockResolvedValue(null);
  });

  afterAll(async () => {
    if (!prisma) {
      return;
    }
    try {
      await prisma.group_orders.deleteMany({});
      await prisma.buy_groups.deleteMany({});
      await prisma.user_cards.deleteMany({});
      await prisma.account_deletion_requests.deleteMany({});
      await prisma.productos.deleteMany({});
      await prisma.categories.deleteMany({});
      await prisma.profiles.deleteMany({});
      await prisma.nodos.deleteMany({});
      await prisma.$executeRawUnsafe('DELETE FROM auth.users');
    } finally {
      await prisma.$disconnect();
    }
  });

  describe('Safety Guard', () => {
    it('should reject non-loopback, invalid, and non-postgres URLs unconditionally even when ALLOW_E2E_ON_REMOTE_DB is true', () => {
      const previousAllow = process.env.ALLOW_E2E_ON_REMOTE_DB;
      process.env.ALLOW_E2E_ON_REMOTE_DB = 'true';
      try {
        const rejectedUrls = [
          'postgresql://postgres:secret@db.example.supabase.co:5432/postgres',
          'postgresql://postgres:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
          'postgresql://postgres:secret@db.example.supabase.in:5432/postgres',
          'postgresql://postgres:secret@prod.rds.amazonaws.com:5432/postgres',
          'not-a-valid-url',
          'http://127.0.0.1:5432/postgres',
          'postgresql://postgres:secret@127.0.0.1:5439/postgres?host=db.example.supabase.co',
          'postgresql://postgres:secret@127.0.0.1:5439/postgres?%68ost=db.example.supabase.co',
          'postgresql://postgres:secret@localhost:5439/postgres?host=/cloudsql/project:region:instance',
          'postgresql://postgres:secret@127.0.0.1:5439/postgres?hostaddr=8.8.8.8',
        ];
        for (const url of rejectedUrls) {
          expect(() => assertSafeLocalDatabaseUrl(url)).toThrow(/HARD SAFETY STOP/i);
        }

        const acceptedUrls = [
          'postgresql://postgres:postgres@127.0.0.1:5439/redeco_test',
          'postgres://postgres:postgres@localhost:5439/redeco_test',
          'postgresql://postgres:postgres@[::1]:5439/redeco_test',
        ];
        for (const url of acceptedUrls) {
          expect(() => assertSafeLocalDatabaseUrl(url)).not.toThrow();
        }
      } finally {
        if (previousAllow === undefined) {
          delete process.env.ALLOW_E2E_ON_REMOTE_DB;
        } else {
          process.env.ALLOW_E2E_ON_REMOTE_DB = previousAllow;
        }
      }
    });
  });

  describe('Row-Level Security (RLS) Enforcement', () => {
    it('should allow anon to read public catalog tables (categories, nodos, productos)', async () => {
      const result = await runRolledBackAsRole('anon', '', async (tx) => {
        const [categories, nodos, productos] = await Promise.all([
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.categories`,
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.nodos`,
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.productos`,
        ]);
        return { categories, nodos, productos };
      });

      expect(result.categories.length).toBeGreaterThan(0);
      expect(result.nodos.length).toBeGreaterThan(0);
      expect(result.productos.length).toBeGreaterThan(0);
    });

    it('should hide private tables from anon (0 rows on user_cards, group_orders, account_deletion_requests, profiles)', async () => {
      const result = await runRolledBackAsRole('anon', '', async (tx) => {
        const [cards, orders, deletions, profiles] = await Promise.all([
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.user_cards`,
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.group_orders`,
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.account_deletion_requests`,
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.profiles`,
        ]);
        return { cards, orders, deletions, profiles };
      });

      expect(result.cards).toHaveLength(0);
      expect(result.orders).toHaveLength(0);
      expect(result.deletions).toHaveLength(0);
      expect(result.profiles).toHaveLength(0);
    });

    it('should allow authenticated CLIENTE to read only their own profiles, user_cards, group_orders, and account_deletion_requests', async () => {
      const claims = getMockClaims({ sub: ids.userA, app_metadata: { role: 'CLIENTE' } });

      const result = await runRolledBackAsRole('authenticated', claims, async (tx) => {
        const [profiles, cards, orders, deletions] = await Promise.all([
          tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.profiles`,
          tx.$queryRaw<Array<{ id: string; profile_id: string }>>`SELECT id, profile_id FROM public.user_cards`,
          tx.$queryRaw<Array<{ id: string; profile_id: string }>>`SELECT id, profile_id FROM public.group_orders`,
          tx.$queryRaw<Array<{ id: string; profile_id: string }>>`SELECT id, profile_id FROM public.account_deletion_requests`,
        ]);
        return { profiles, cards, orders, deletions };
      });

      expect(result.profiles.map((r) => r.id)).toEqual([ids.userA]);
      expect(result.cards.map((r) => r.id)).toEqual([ids.cardA]);
      expect(result.orders.map((r) => r.id)).toEqual([ids.orderA]);
      expect(result.deletions.map((r) => r.id)).toEqual([ids.deletionA]);
    });

    it('should block authenticated CLIENTE from inserting, updating, or deleting buy_groups, group_orders, user_cards, and account_deletion_requests', async () => {
      const claims = getMockClaims({ sub: ids.userA, app_metadata: { role: 'CLIENTE' } });

      // INSERT violations raise Postgres 42501 / row-level security error.
      await expectRlsInsertDenied(
        'authenticated',
        claims,
        `INSERT INTO public.buy_groups (product_id, node_id, status, target_size) VALUES ($1::uuid, $2::uuid, 'OPEN', 2)`,
        ids.productCatalog,
        ids.nodeA,
      );
      await expectRlsInsertDenied(
        'authenticated',
        claims,
        `INSERT INTO public.group_orders (group_id, profile_id, quantity, unit_price, status) VALUES ($1::uuid, $2::uuid, 1, 100, 'PENDING')`,
        ids.groupOpenNodeB,
        ids.userA,
      );
      await expectRlsInsertDenied(
        'authenticated',
        claims,
        `INSERT INTO public.user_cards (profile_id, card_id, last_four, brand, expiration_mo, expiration_yr) VALUES ($1::uuid, 'hacked', '1111', 'visa', 12, 2030)`,
        ids.userA,
      );
      await expectRlsInsertDenied(
        'authenticated',
        claims,
        `INSERT INTO public.account_deletion_requests (profile_id, reason, status) VALUES ($1::uuid, 'direct', 'PENDING')`,
        ids.userA,
      );

      // UPDATE/DELETE under PostgreSQL RLS silently match 0 rows when no permissive policy applies.
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `UPDATE public.buy_groups SET status = 'CANCELLED' WHERE id = $1::uuid`,
        ids.groupOpenNodeB,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `DELETE FROM public.buy_groups WHERE id = $1::uuid`,
        ids.groupOpenNodeB,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `UPDATE public.group_orders SET status = 'CANCELLED' WHERE id = $1::uuid`,
        ids.orderA,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `DELETE FROM public.group_orders WHERE id = $1::uuid`,
        ids.orderA,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `UPDATE public.user_cards SET last_four = '9999' WHERE id = $1::uuid`,
        ids.cardA,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `DELETE FROM public.user_cards WHERE id = $1::uuid`,
        ids.cardA,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `UPDATE public.account_deletion_requests SET status = 'APPROVED' WHERE id = $1::uuid`,
        ids.deletionA,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        claims,
        `DELETE FROM public.account_deletion_requests WHERE id = $1::uuid`,
        ids.deletionA,
      );

      // Confirm seeded rows remain untouched.
      const [group, order, card, deletion] = await Promise.all([
        prisma.buy_groups.findUnique({ where: { id: ids.groupOpenNodeB } }),
        prisma.group_orders.findUnique({ where: { id: ids.orderA } }),
        prisma.user_cards.findUnique({ where: { id: ids.cardA } }),
        prisma.account_deletion_requests.findUnique({ where: { id: ids.deletionA } }),
      ]);
      expect(group?.status).toBe('OPEN');
      expect(order?.status).toBe('CONFIRMED');
      expect(card?.last_four).toBe('4242');
      expect(deletion?.status).toBe('PENDING');
    });

    it('should allow authenticated ADMIN (via app_metadata.role) full management and global read access', async () => {
      const adminClaims = getMockClaims({ sub: ids.admin, app_metadata: { role: 'ADMIN' } });

      const result = await runRolledBackAsRole('authenticated', adminClaims, async (tx) => {
        const allOrders = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.group_orders`;
        const allDeletions = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.account_deletion_requests`;

        const catId = crypto.randomUUID();
        const nodeId = crypto.randomUUID();
        const prodId = crypto.randomUUID();
        const groupId = crypto.randomUUID();
        const orderId = crypto.randomUUID();

        const catIns = await tx.$executeRaw`INSERT INTO public.categories (id, name) VALUES (${catId}::uuid, 'Admin Cat')`;
        const catUpd = await tx.$executeRaw`UPDATE public.categories SET name = 'Admin Cat 2' WHERE id = ${catId}::uuid`;

        const nodeIns = await tx.$executeRaw`INSERT INTO public.nodos (id, name, address, manager_name) VALUES (${nodeId}::uuid, 'Nodo Admin', 'Calle 1', 'Ada')`;
        const nodeUpd = await tx.$executeRaw`UPDATE public.nodos SET name = 'Nodo Admin 2' WHERE id = ${nodeId}::uuid`;

        const prodIns = await tx.$executeRaw`INSERT INTO public.productos (id, name, price, bulk_size, stock, category_id) VALUES (${prodId}::uuid, 'Prod Admin', 900, 2, 4, ${catId}::uuid)`;
        const prodUpd = await tx.$executeRaw`UPDATE public.productos SET price = 950 WHERE id = ${prodId}::uuid`;

        const grpIns = await tx.$executeRaw`INSERT INTO public.buy_groups (id, product_id, node_id, status, target_size) VALUES (${groupId}::uuid, ${prodId}::uuid, ${nodeId}::uuid, 'OPEN', 2)`;
        const grpUpd = await tx.$executeRaw`UPDATE public.buy_groups SET status = 'READY_FOR_PICKUP' WHERE id = ${groupId}::uuid`;

        const ordIns = await tx.$executeRaw`INSERT INTO public.group_orders (id, group_id, profile_id, quantity, unit_price, status) VALUES (${orderId}::uuid, ${groupId}::uuid, ${ids.userA}::uuid, 1, 950, 'CONFIRMED')`;
        const ordUpd = await tx.$executeRaw`UPDATE public.group_orders SET status = 'FINALIZED' WHERE id = ${orderId}::uuid`;

        const ordDel = await tx.$executeRaw`DELETE FROM public.group_orders WHERE id = ${orderId}::uuid`;
        const grpDel = await tx.$executeRaw`DELETE FROM public.buy_groups WHERE id = ${groupId}::uuid`;
        const prodDel = await tx.$executeRaw`DELETE FROM public.productos WHERE id = ${prodId}::uuid`;
        const nodeDel = await tx.$executeRaw`DELETE FROM public.nodos WHERE id = ${nodeId}::uuid`;
        const catDel = await tx.$executeRaw`DELETE FROM public.categories WHERE id = ${catId}::uuid`;

        return {
          allOrdersCount: allOrders.length,
          allDeletionsCount: allDeletions.length,
          counts: [
            catIns, catUpd, catDel,
            nodeIns, nodeUpd, nodeDel,
            prodIns, prodUpd, prodDel,
            grpIns, grpUpd, grpDel,
            ordIns, ordUpd, ordDel,
          ],
        };
      });

      expect(result.allOrdersCount).toBeGreaterThanOrEqual(3);
      expect(result.allDeletionsCount).toBe(2);
      expect(result.counts).toEqual(Array(15).fill(1));
    });

    it('should deny admin writes when ADMIN is spoofed only in user_metadata.role', async () => {
      const spoofedClaims = getMockClaims({
        sub: ids.userA,
        app_metadata: { role: 'CLIENTE' },
        user_metadata: { role: 'ADMIN' },
      });

      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.categories (name) VALUES ('Spoofed Cat')`,
      );
      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.nodos (name, address, manager_name) VALUES ('Spoofed', 'Calle 9', 'Mallory')`,
      );
      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.productos (name, price, bulk_size, stock) VALUES ('Spoofed', 10, 1, 1)`,
      );
      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.buy_groups (product_id, node_id, status, target_size) VALUES ($1::uuid, $2::uuid, 'OPEN', 2)`,
        ids.productCatalog,
        ids.nodeA,
      );
      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.group_orders (group_id, profile_id, quantity, unit_price, status) VALUES ($1::uuid, $2::uuid, 1, 100, 'CONFIRMED')`,
        ids.groupOpenNodeB,
        ids.userA,
      );
      await expectRlsInsertDenied(
        'authenticated',
        spoofedClaims,
        `INSERT INTO public.account_deletion_requests (profile_id, reason, status) VALUES ($1::uuid, 'spoof', 'PENDING')`,
        ids.userB,
      );

      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        spoofedClaims,
        `UPDATE public.productos SET price = 1 WHERE id = $1::uuid`,
        ids.productCatalog,
      );
      await expectRowCountZeroOnRoleMutation(
        'authenticated',
        spoofedClaims,
        `DELETE FROM public.categories WHERE id = $1::uuid`,
        ids.categoryA,
      );
    });

    it('should revoke EXECUTE on SECURITY DEFINER functions from anon and authenticated', async () => {
      const checks = await prisma.$queryRaw<
        Array<{ fn: string; anon_exec: boolean; auth_exec: boolean; auth_admin_exec: boolean }>
      >`
        SELECT
          fn,
          has_function_privilege('anon', fn, 'EXECUTE') AS anon_exec,
          has_function_privilege('authenticated', fn, 'EXECUTE') AS auth_exec,
          has_function_privilege('supabase_auth_admin', fn, 'EXECUTE') AS auth_admin_exec
        FROM unnest(ARRAY[
          'public.rls_auto_enable()',
          'public.custom_access_token_hook(jsonb)',
          'public.handle_new_user()',
          'public.handle_deleted_user()'
        ]) AS fn
      `;

      expect(checks).toHaveLength(4);
      for (const row of checks) {
        expect(row.anon_exec).toBe(false);
        expect(row.auth_exec).toBe(false);
      }

      const hookRow = checks.find((r) => r.fn === 'public.custom_access_token_hook(jsonb)');
      expect(hookRow?.auth_admin_exec).toBe(true);
    });
  });

  describe('Database Triggers, Constraints & Hardening Indexes', () => {
    it('should create profile with hardcoded CLIENTE role on auth.users insert, inject role in custom_access_token_hook, and delete profile on auth.users delete', async () => {
      const triggerUserId = crypto.randomUUID();
      await prisma.$executeRaw`
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES (
          ${triggerUserId}::uuid,
          'trigger-test@redeco.test',
          '{"first_name":"Tati","last_name":"Trigger","role":"ADMIN"}'::jsonb
        )
      `;

      const createdProfile = await prisma.profiles.findUnique({ where: { id: triggerUserId } });
      expect(createdProfile).not.toBeNull();
      expect(createdProfile?.email).toBe('trigger-test@redeco.test');
      expect(createdProfile?.first_name).toBe('Tati');
      expect(createdProfile?.last_name).toBe('Trigger');
      expect(createdProfile?.role).toBe('CLIENTE');

      // Invoke hook as supabase_auth_admin to verify real privilege + search_path = '' safety.
      const clienteEvent = await runRolledBackAsRole(
        'supabase_auth_admin',
        '',
        async (tx) => {
          const rows = await tx.$queryRaw<Array<{ result: any }>>`
            SELECT public.custom_access_token_hook(
              jsonb_build_object('user_id', ${triggerUserId}::text, 'claims', '{}'::jsonb)
            ) AS result
          `;
          return rows[0]?.result;
        },
      );
      expect(clienteEvent?.claims?.app_metadata?.role).toBe('CLIENTE');

      await prisma.profiles.update({
        where: { id: triggerUserId },
        data: { role: 'ADMIN' },
      });

      const adminEvent = await runRolledBackAsRole(
        'supabase_auth_admin',
        '',
        async (tx) => {
          const rows = await tx.$queryRaw<Array<{ result: any }>>`
            SELECT public.custom_access_token_hook(
              jsonb_build_object('user_id', ${triggerUserId}::text, 'claims', '{}'::jsonb)
            ) AS result
          `;
          return rows[0]?.result;
        },
      );
      expect(adminEvent?.claims?.app_metadata?.role).toBe('ADMIN');

      await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${triggerUserId}::uuid`;
      const deletedProfile = await prisma.profiles.findUnique({ where: { id: triggerUserId } });
      expect(deletedProfile).toBeNull();
    });

    it('should accept FINALIZED and reject BOGUS_STATUS on group_orders CHECK constraint', async () => {
      const finalizedOrderId = crypto.randomUUID();
      await prisma.group_orders.create({
        data: {
          id: finalizedOrderId,
          group_id: ids.groupReady,
          profile_id: ids.userA,
          quantity: 1,
          unit_price: 3500,
          status: 'FINALIZED',
        },
      });

      const stored = await prisma.group_orders.findUnique({ where: { id: finalizedOrderId } });
      expect(stored?.status).toBe('FINALIZED');
      await prisma.group_orders.delete({ where: { id: finalizedOrderId } });

      let bogusError: unknown = null;
      try {
        await prisma.group_orders.create({
          data: {
            group_id: ids.groupReady,
            profile_id: ids.userA,
            quantity: 1,
            unit_price: 3500,
            status: 'BOGUS_STATUS',
          },
        });
      } catch (error) {
        bogusError = error;
      }
      expect(extractPgErrorText(bogusError)).toMatch(/check_group_orders_status|23514/i);
    });

    it('should have profiles.withdrawal_otp widened to VARCHAR(64) and all 8 hardening indexes present', async () => {
      const columns = await prisma.$queryRaw<
        Array<{ data_type: string; character_maximum_length: number }>
      >`
        SELECT data_type, character_maximum_length
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'withdrawal_otp'
      `;
      expect(columns).toHaveLength(1);
      expect(columns[0].data_type).toBe('character varying');
      expect(Number(columns[0].character_maximum_length)).toBe(64);

      const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
      `;
      const indexNames = new Set(indexes.map((row) => row.indexname));
      for (const expectedIndex of EXPECTED_HARDENING_INDEXES) {
        expect(indexNames.has(expectedIndex)).toBe(true);
      }
    });
  });

  describe('Prisma Repositories against PostgreSQL 17', () => {
    it('should store 64-char HMAC withdrawal OTP hash, clear it on delivery, finalize order/group, and reject reuse', async () => {
      const generated = await nodesRepo.generateWithdrawalOtp(ids.otpClient);
      expect(generated.otp).toMatch(/^\d{6}$/);

      const profileAfterGen = await prisma.profiles.findUnique({
        where: { id: ids.otpClient },
        select: { withdrawal_otp: true, withdrawal_otp_exp: true },
      });
      expect(profileAfterGen?.withdrawal_otp).toMatch(/^[a-f0-9]{64}$/);
      expect(profileAfterGen?.withdrawal_otp).not.toBe(generated.otp);
      expect(profileAfterGen?.withdrawal_otp_exp).not.toBeNull();

      const deliveryResult = await nodesRepo.confirmDelivery(
        ids.otpClient,
        generated.otp,
        [ids.orderOtp],
        ids.coordinator,
        'NODO',
      );
      expect(deliveryResult.success).toBe(true);

      const [profileAfterDelivery, orderAfterDelivery, groupAfterDelivery] = await Promise.all([
        prisma.profiles.findUnique({
          where: { id: ids.otpClient },
          select: { withdrawal_otp: true, withdrawal_otp_exp: true },
        }),
        prisma.group_orders.findUnique({ where: { id: ids.orderOtp } }),
        prisma.buy_groups.findUnique({ where: { id: ids.groupOtp } }),
      ]);
      expect(profileAfterDelivery?.withdrawal_otp).toBeNull();
      expect(profileAfterDelivery?.withdrawal_otp_exp).toBeNull();
      expect(orderAfterDelivery?.status).toBe('FINALIZED');
      expect(groupAfterDelivery?.status).toBe('FINALIZED');
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'buyGroup.retrieved',
        expect.objectContaining({ email: 'otp-client@redeco.test' }),
      );

      await expect(
        nodesRepo.confirmDelivery(
          ids.otpClient,
          generated.otp,
          [ids.orderOtp],
          ids.coordinator,
          'NODO',
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('should complete group, capture held payments, decrement stock, and confirm orders via joinOrCreateGroup', async () => {
      let paymentCounter = 1;
      mockMercadoPago.createPreauthorizedPayment.mockImplementation(async () => ({
        id: `pay_happy_${paymentCounter++}`,
        status: 'authorized',
      }));
      mockMercadoPago.capturePayment.mockResolvedValue(true);

      const firstOrder = await buyGroupsRepo.joinOrCreateGroup(
        ids.userA,
        getMockJoinGroupDto({
          productId: ids.productHappyFlow,
          nodeId: ids.nodeA,
          quantity: 1,
          cardholderEmail: 'cliente-a@redeco.test',
        }),
      );
      expect(firstOrder.status).toBe('PAYMENT_HELD');

      const secondOrder = await buyGroupsRepo.joinOrCreateGroup(
        ids.userB,
        getMockJoinGroupDto({
          productId: ids.productHappyFlow,
          nodeId: ids.nodeA,
          quantity: 1,
          cardholderEmail: 'cliente-b@redeco.test',
        }),
      );
      expect(secondOrder.status).toBe('CONFIRMED');
      expect(mockMercadoPago.capturePayment).toHaveBeenCalledTimes(2);

      const [productAfter, groupAfter] = await Promise.all([
        prisma.productos.findUnique({ where: { id: ids.productHappyFlow } }),
        prisma.buy_groups.findFirst({
          where: { product_id: ids.productHappyFlow, node_id: ids.nodeA },
          include: { group_orders: true },
        }),
      ]);

      expect(productAfter?.stock).toBe(2);
      expect(groupAfter?.status).toBe('COMPLETED');
      expect(groupAfter?.group_orders).toHaveLength(2);
      expect(groupAfter?.group_orders.every((o) => o.status === 'CONFIRMED')).toBe(true);

      // emitGroupEvent is fired without await in PrismaBuyGroupsRepository.
      await waitForCondition(() => mockEventEmitter.emit.mock.calls.length > 0);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'buyGroup.consolidated',
        expect.objectContaining({
          emails: expect.arrayContaining(['cliente-a@redeco.test', 'cliente-b@redeco.test']),
        }),
      );
    });

    it('should roll back and refund captured payment when closing transaction hits OUT_OF_STOCK', async () => {
      mockMercadoPago.createPreauthorizedPayment.mockResolvedValueOnce({
        id: 'pay_rollback_1',
        status: 'authorized',
      });
      mockMercadoPago.capturePayment.mockImplementationOnce(async () => {
        // Deplete stock after the pre-capture check so the closing TX hits OUT_OF_STOCK.
        await prisma.productos.update({
          where: { id: ids.productOutOfStockRollback },
          data: { stock: 0 },
        });
        return true;
      });
      mockMercadoPago.refundPayment.mockResolvedValueOnce(true);

      await expect(
        buyGroupsRepo.joinOrCreateGroup(
          ids.userA,
          getMockJoinGroupDto({
            productId: ids.productOutOfStockRollback,
            nodeId: ids.nodeA,
            quantity: 2,
          }),
        ),
      ).rejects.toThrow(/OUT_OF_STOCK/);

      expect(mockMercadoPago.refundPayment).toHaveBeenCalledTimes(1);

      const [productAfter, groupAfter] = await Promise.all([
        prisma.productos.findUnique({ where: { id: ids.productOutOfStockRollback } }),
        prisma.buy_groups.findFirst({
          where: { product_id: ids.productOutOfStockRollback, node_id: ids.nodeA },
          include: { group_orders: true },
        }),
      ]);

      expect(productAfter?.stock).toBe(0);
      expect(groupAfter?.status).toBe('CANCELLED');
      expect(groupAfter?.group_orders).toHaveLength(1);
      expect(groupAfter?.group_orders[0].status).toBe('CANCELLED');
    });

    it('should cancel hold and group before capture if stock reaches zero during pre-authorization', async () => {
      mockMercadoPago.createPreauthorizedPayment.mockImplementationOnce(async () => {
        await prisma.productos.update({
          where: { id: ids.productPreCaptureOutOfStock },
          data: { stock: 0 },
        });
        return { id: 'pay_precapture_oos', status: 'authorized' };
      });
      mockMercadoPago.cancelPayment.mockResolvedValueOnce(true);

      let caught: unknown = null;
      try {
        await buyGroupsRepo.joinOrCreateGroup(
          ids.userA,
          getMockJoinGroupDto({
            productId: ids.productPreCaptureOutOfStock,
            nodeId: ids.nodeA,
            quantity: 2,
          }),
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(BadRequestException);
      expect((caught as Error).message).toMatch(/sin stock/i);
      expect(mockMercadoPago.capturePayment).not.toHaveBeenCalled();
      expect(mockMercadoPago.cancelPayment).toHaveBeenCalledTimes(1);

      const groupAfter = await prisma.buy_groups.findFirst({
        where: { product_id: ids.productPreCaptureOutOfStock, node_id: ids.nodeA },
        include: { group_orders: true },
      });
      expect(groupAfter?.status).toBe('CANCELLED');
      expect(groupAfter?.group_orders).toHaveLength(1);
      expect(groupAfter?.group_orders[0].status).toBe('CANCELLED');
    });
  });
});
