# Reglas y Convenciones del Proyecto: Redeco

Este documento contiene las reglas de desarrollo, arquitectura y convenciones establecidas para el Trabajo Final Integrador (TFI) **Redeco (Red de compras comunitarias.)**.

---

## 1. Convención de Commits (Git)
Adoptamos el estándar de **Conventional Commits** en español con prefijos técnicos en inglés:
* **Formato**: `<tipo-en-ingles>(<scope>): <descripción en español>`
* **Ejemplos**:
  * `feat(auth): implementar flujo de registro en dos pasos con verificación OTP`
  * `fix(api): corregir mapeo de tipo AppError en registro`
  * `docs(readme): actualizar estructura del monorepo`

---

## 2. Base de Datos & PostgreSQL (Supabase como host administrado)
* **Arquitectura Database-First**: Las migraciones SQL versionadas en [`supabase/migrations/`](supabase/migrations/) son la fuente de verdad del esquema, restricciones CHECK, políticas RLS, triggers e índices en PostgreSQL. Prisma ORM (`backend/prisma/schema.prisma`) se utiliza **exclusivamente como cliente de consultas y transacciones en el backend**. No usar `prisma migrate dev`; al modificar columnas en SQL, sincronizar `schema.prisma` (`prisma db pull` o ajuste compatible) y ejecutar `npx prisma generate`.
* **Gestión de Entornos**: Desarrollo local corre contra PostgreSQL en Docker (`docker-compose.yml`) o base de pruebas dedicada; producción corre en PostgreSQL administrado. Queda estrictamente bloqueado ejecutar pruebas `test:e2e` contra `supabase.co` sin `ALLOW_E2E_ON_REMOTE_DB=true`.
* **MultiSchema y Foreign Keys**: Se mantiene `multiSchema` (`["auth", "public"]`) en `schema.prisma` para introspeccionar `auth.users` sin errores.
* **Idioma del Esquema**: Todo el diseño de tablas, columnas y constraints se define en **inglés** (ej. `products`/`productos`, `nodos`, `profiles`, `buy_groups`, `group_orders`, `user_cards`, `account_deletion_requests`).
* **Seguridad (RLS) y Desacoplamiento de Escrituras**:
  * RLS debe estar **activo por defecto** en todas las tablas públicas.
  * Toda mutación sensible de negocio (crear/unirse a bultos, pagos, tarjetas, retiro OTP, catálogo, nodos) ocurre **únicamente mediante el backend NestJS**; desde PostgREST (`authenticated`/`anon`) no se permiten escrituras directas sobre `buy_groups`, `group_orders` ni `user_cards`.
  * Las políticas administrativas verifican rol en **mayúsculas** (`UPPER(COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'ADMIN'`), nunca `user_metadata`.
  * Todas las funciones `SECURITY DEFINER` fijan `SET search_path = ''` y revocan `EXECUTE` de `PUBLIC`, `anon` y `authenticated`.

---

## 3. Frontend: Angular (v20) & Ionic (v8)
* **Desacoplamiento de Identidad (`AUTH_PROVIDER`) y HTTP (`apiFetch`)**:
  * Ningún servicio ni página de negocio importa `@supabase/supabase-js` directamente. El único adaptador permitido es `SupabaseAuthAdapter` (`src/app/core/adapters/supabase-auth.adapter.ts`), inyectado mediante el token `AUTH_PROVIDER` (`src/app/core/ports/auth-provider.port.ts`) en `main.ts`.
  * Todas las llamadas HTTP al backend deben usar `apiFetch` (`src/app/core/utils/api-client.util.ts`) con timeout e interfaces tipadas.
  * En frontend nunca se confía en `user_metadata.role` para derivar permisos.
* **Formularios**: Se utiliza **estrictamente** Formularios Reactivos (`ReactiveFormsModule` con `FormBuilder` / `FormControl` y `Validators`). Prohibido `ngModel` en lógica o formularios.
* **Componentes y Plantillas**:
  * Componentes standalone de Angular e Ionic.
  * **Control Flow Nativo (Angular 17+)**: Usar `@if`, `@else`, `@for`, `@switch`. Prohibido `*ngIf`, `*ngFor`, `*ngSwitch`.
  * **Importaciones Granulares**: Prohibido `CommonModule` e `IonicModule` completos. Importar pipes específicos (`NgClass`, `CurrencyPipe`, `DecimalPipe`, `DatePipe`) desde `@angular/common` y componentes concretos desde `@ionic/angular/standalone`.
* **Gestión de Estado y Carga**:
  * Caché en memoria (`BehaviorSubject` + Signals) en `AuthService` para resolución síncrona de guards (`authGuard`, `roleGuard`, `nodeGuard`, `guestGuard`), reiniciando `lastFetchedProfileId` al cerrar o vencer la sesión.
  * Enrutamiento con `NoPreloading` para evitar precarga innecesaria de módulos de otros roles.
* **UI/UX Híbrida (Ionic + Tailwind) y Diseño Responsive por Rol**:
  * `app.component.html` usa contenedor fluido sin encapsular el escritorio a `430px`.
  * `CLIENTE` mantiene experiencia mobile-first compacta en teléfono y hasta `max-w-5xl` en desktop; `ADMIN` y `NODO` utilizan contenedores backoffice amplios (`max-w-7xl` + grillas `md:`/`lg:`).
  * Shadow DOM de Ionic estilizado mediante variables CSS arbitrarias (`[--background:#006b4d]`, `[--color:#ffffff]`) y tokens globales en `src/theme/variables.scss`.
  * En popups de mapas Leaflet, construir nodos DOM con `.textContent` (nunca interpolar strings HTML sin sanitizar).
  * Paleta oficial: Verde `#006b4d` y Azul Oscuro `#002d4b`.

---

## 4. Backend: NestJS (v11)
* **Arquitectura Modular y Puertos**: Mantener `Module / Controller / Service / Repository` + abstracciones desacopladas:
  * Identidad: `AUTH_TOKEN_VERIFIER` (`SupabaseJwksVerifier` o `StandardJwtVerifier` según `AUTH_PROVIDER`).
  * Almacenamiento de imágenes: `STORAGE_PROVIDER` (`ExternalUrlStorageProvider` o `S3CompatibleStorageProvider` según `STORAGE_DRIVER`).
* **Base de Datos & ORM**: Exclusivamente **Prisma ORM** vía `PrismaService` y repositorios concretos. `@supabase/supabase-js` no debe instalarse ni importarse en el backend.
* **Perímetro, Seguridad y Pagos**:
  * `ValidationPipe` global estricto (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`), `helmet()`, `ThrottlerGuard`, CORS por allowlist (`ALLOWED_ORIGINS`), Swagger deshabilitado en producción por defecto (`ENABLE_SWAGGER=false`), probes `/health` y `/health/ready`.
  * `RolesGuard` fail-closed (exige metadata `@Roles(...)` explícita).
  * PIN de retiro de **6 dígitos** almacenado como hash **HMAC-SHA256** (`withdrawal_otp VARCHAR(64)`), con expiración obligatoria, bloqueo tras 5 intentos fallidos y cero exposición en logs/respuestas/QR.
  * Expiración cron en horario `America/Argentina/Buenos_Aires` + endpoint autenticado `POST /buy-groups/internal/expire` (disparable por GitHub Actions con `X-Cron-Secret` o JWT `ADMIN`).
* **Validación**: NestJS DTOs con `class-validator`, `class-transformer` y `PartialType`.

---

## 5. Metodología de Desarrollo, QA y DevOps
* **TDD Estricto (`strict_tdd: true`)**: Toda lógica nueva requiere tests automatizados:
  * **Backend**: Jest (`npm test`)
  * **Frontend**: Jasmine / Karma (`ng test --watch=false --browsers=ChromeHeadlessCI`)
* **CI/CD & Contenedores**:
  * Validación automática en GitHub Actions (`.github/workflows/ci.yml`): higiene de secretos, tests + builds de backend y frontend.
  * Cron externo diario en `.github/workflows/expire-buy-groups-cron.yml`.
  * Blueprint de deploy en Render (`render.yaml`), Dockerfile multi-stage (`backend/Dockerfile`), Vercel SPA (`frontend/vercel.json`) y entorno local reproducibles (`docker-compose.yml`, `start-dev.ps1`).

---

## 6. Integración con Mercado Pago
* **Sandbox y Pruebas**: Se utiliza el Sandbox de Mercado Pago (credenciales y usuarios de prueba) en desarrollo y testing; la integración está homologada al 100/100 con él. En entornos locales/testing (`NODE_ENV !== 'production'`) también se permite `BYPASS_PAYMENTS=true`. Los webhooks no se prueban contra Render: si se necesitan en local, se expone el puerto del backend con un túnel (ngrok o Cloudflare Tunnel) y se configura esa URL en la aplicación de prueba de Mercado Pago.
* **Entorno Productivo y Protecciones**: En `NODE_ENV=production`, `MercadoPagoService` falla cerrado si falta `MERCADO_PAGO_ACCESS_TOKEN`, si empieza con `MOCK_` o si `BYPASS_PAYMENTS=true`. Todo request externo usa timeout (`15s`) y clave `X-Idempotency-Key` determinística.

---

## 7. Nomenclatura y Marca (Branding)
* **Nombre Oficial**: El nombre exclusivo de la plataforma y del proyecto es **Redeco** (en singular, nunca agregar una `'s'` final).
* **Significado**: **Redeco – Red de compras comunitarias**.
* **Regla Estricta**: Prohibido usar plurales o variantes con `'s'` final sobre la marca en código, UI, plantillas, correos o documentación; usar siempre **Redeco**.

---

## 8. Delegación a subagentes y ahorro de tokens
* **Sesión principal (Sonnet) como orquestadora**: delegar según el tipo de tarea usando los agentes de `.claude/agents/`:
  * `explorer` (haiku): exploración amplia, búsquedas y mapeo de código (solo lectura).
  * `implementer` (sonnet): implementación con alcance y plan ya definidos.
  * `auditor` (opus): revisión de seguridad, pagos, RLS y concurrencia; usar solo en cambios críticos.
* Delegar únicamente exploración amplia o trabajo mecánico voluminoso; las tareas chicas se resuelven inline (cada subagente recarga contexto).
* Para preguntas estructurales, consultar primero CodeGraph (`.codegraph/`) antes de usar Grep/Read masivos.
* No leer lockfiles, PDFs ni `supabase/prod_schema_crudo.sql` (bloqueados en `.claude/settings.json`).
