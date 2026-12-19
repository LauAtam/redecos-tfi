# Auditoría Punta a Punta y Plan de Migración Arquitectónica — Redeco

> **Rama de trabajo**: `feat/e2e-audit-architecture-hardening` (base `main@c32b52f`, sin alterar `main`).  
> **Fecha**: Diciembre 2026  
> **Estado**: Auditoría + remediación completa punta a punta + suite de verificación y configuración DevOps listas para revisión antes del pasaje a `main`.

---

## 1. Comprensión del Sistema y Arquitectura Resultante

**Redeco** (*Red de compras comunitarias*) coordina compras colectivas por bulto cerrado entre tres roles:

1. **`CLIENTE` (Vecino comprador)**: selecciona un Punto de Retiro (`NODO`), navega productos mayoristas, guarda tarjetas con tokenización directa en **Mercado Pago SDK v2**, pre-autoriza reservas (`PAYMENT_HELD`), sigue el progreso diario del grupo (vencimiento a las `23:59:59` hora Argentina), y retira con credencial QR (`profileId`) + PIN de **6 dígitos**.
2. **`NODO` (Coordinador de punto de retiro)**: recibe bultos en tránsito (`SHIPPED -> READY_FOR_PICKUP`), consulta entregas listas y confirma retiros (`CONFIRMED -> FINALIZED`) validando el PIN dictado por el vecino.
3. **`ADMIN` (Gestor de la red)**: administra catálogo (CRUD + importación CSV), nodos georreferenciados en Leaflet, consolidación de compras hacia mayoristas (`COMPLETED -> PROCESSING_ORDER -> SHIPPED -> READY_FOR_PICKUP`), cancelaciones/reembolsos en Mercado Pago y métricas globales.

### Inventario Real de Dependencias con Supabase (Hallazgo Clave)
Al auditar línea por línea frontend, backend y esquema SQL (`prod_schema_crudo.sql`):

| Servicio | ¿Se usa realmente? | Evidencia en el código | Nivel de acoplamiento |
| --- | --- | --- | --- |
| **PostgreSQL administrado** | **Sí** | Prisma ORM en `backend/src/**` + poolers `DATABASE_URL` / `DIRECT_URL` | **Bajo** (PostgreSQL 17 estándar + schema `auth` / RLS) |
| **Supabase Auth** | **Sí** | Solo [`supabase-auth.adapter.ts`](../frontend/src/app/core/adapters/supabase-auth.adapter.ts) en frontend + JWKS/JWT verifier en backend | **Medio → Desacoplado vía puertos** (`AUTH_PROVIDER` + `AuthTokenVerifier`) |
| **Supabase Storage** | **No** | Las imágenes usan URLs externas (`image_url` string / CSV) | **Nulo** (abstraído tras `STORAGE_PROVIDER` con soporte S3/R2 listo) |
| **PostgREST (Data API)** | **No en app** | Nunca usado por Angular ni NestJS, pero **expuesto con RLS permisivas** en DB | **Eliminado riesgo en migración SQL** |
| **Realtime / Edge Functions / RPCs** | **No** | Cero suscripciones Realtime y cero Edge Functions | **Nulo** |

---

## 2. Registro de Issues en GitHub (`LauAtam/redecos-tfi`)

Todas las inconsistencias detectadas en la auditoría inicial fueron registradas como issues categorizados por severidad:

| Issue | Prioridad | Resumen |
| --- | --- | --- |
| [#1](https://github.com/LauAtam/redecos-tfi/issues/1) | `P0 Security` | Token productivo de Mercado Pago, PAN/CVV/DNI de prueba y clave privada SSL TLS (`backend/ssl/key.pem`) en el repositorio Git |
| [#2](https://github.com/LauAtam/redecos-tfi/issues/2) | `P0 Security` | Escalación de privilegios vía `PATCH /profiles/me` (`as any`) y secuestro de nodo por `NODO` modificando `default_node_id` |
| [#3](https://github.com/LauAtam/redecos-tfi/issues/3) | `P0 Security` | Filtración del PIN de retiro en `GET /profiles/:id` y payload QR; falta de control de propiedad de nodo/cliente en `confirmDelivery` |
| [#4](https://github.com/LauAtam/redecos-tfi/issues/4) | `P0 Security` | `POST /buy-groups/test-cron` público sin autenticación y `BYPASS_PAYMENTS` / tokens MOCK habilitables en producción |
| [#5](https://github.com/LauAtam/redecos-tfi/issues/5) | `P0 Payments` | Race conditions en cierre de grupo (doble captura), stock sin validar, grupos expirados huérfanos y fallos de reembolso silenciados |
| [#6](https://github.com/LauAtam/redecos-tfi/issues/6) | `P0 Database/RLS` | Bypass de pagos vía PostgREST (`buy_groups`/`group_orders`/`user_cards`), políticas `'admin'` en minúscula, funciones `SECURITY DEFINER` sin `search_path`, constraint sin `FINALIZED` e índices faltantes |
| [#7](https://github.com/LauAtam/redecos-tfi/issues/7) | `P1 Privacy/UI` | Exposición de emails vecinos en cabecera `To:`, inyección HTML en plantillas de correo y marca plural incorrecta en emails |
| [#8](https://github.com/LauAtam/redecos-tfi/issues/8) | `P1 Backend` | Máquina de estados de grupos sin validar, cron de medianoche en UTC (21:00 ART), KPIs inflados (25% ficticio + órdenes `PAYMENT_HELD`) |
| [#9](https://github.com/LauAtam/redecos-tfi/issues/9) | `P1 Frontend` | XSS almacenado en Leaflet `bindPopup`, caché `lastFetchedProfileId`, confianza en `user_metadata.role`, logout de `NODO`, `/home` y `restricted` roto, validador de registro |
| [#10](https://github.com/LauAtam/redecos-tfi/issues/10) | `P1 UX/UI` | Carcasa móvil fija `430px` en escritorio para Admin/Nodo, scanner QR duplicado sin fallback manual y PIN de 4 vs 6 dígitos |
| [#11](https://github.com/LauAtam/redecos-tfi/issues/11) | `P1 DevOps` | Falta total de CI/CD, Dockerfile, `vercel.json`, `/health`, acoplamiento SSL en arranque, pruebas E2E destructivas sobre `supabase.co` |
| [#12](https://github.com/LauAtam/redecos-tfi/issues/12) | `P2 Architecture` | Puertos de desacoplamiento Supabase/Storage, incumplimientos de `AGENTS.md` (`CommonModule`, `IonicModule`, `*ngIf`, `ngModel`) y specs rotos/ausentes |

---

## 3. Respuestas Estratégicas de Arquitectura

### A. Dependencia de Supabase y Migración Futura
* **Realidad**: El backend ya no depende de `@supabase/supabase-js` (paquete eliminado); solo consulta PostgreSQL estándar vía Prisma y verifica JWT mediante JWKS/HS256 estándar. En frontend, todo Supabase Auth quedó encapsulado en [`SupabaseAuthAdapter`](../frontend/src/app/core/adapters/supabase-auth.adapter.ts) detrás del puerto [`AUTH_PROVIDER`](../frontend/src/app/core/ports/auth-provider.port.ts).
* **Migración sin fricción a otro proveedor**:
  1. **Base de datos**: exportar dump SQL estándar de Supabase a Neon, RDS, Railway o PostgreSQL propio y actualizar `DATABASE_URL` / `DIRECT_URL`.
  2. **Identidad**: cambiar `AUTH_PROVIDER=jwt` en Render con `JWT_SECRET` o `JWT_JWKS_URI` (Auth0, Keycloak, Cognito o módulo NestJS propio) e implementar `AuthProvider` en frontend sin tocar `AuthService`, guards ni componentes.
  3. **Imágenes**: cambiar `STORAGE_DRIVER=s3` para servir assets desde Cloudflare R2 / S3 / MinIO con [`S3CompatibleStorageProvider`](../backend/src/products/storage/s3-compatible-storage.provider.ts).

### B. Mejoras de Deploy y DevOps
* **Despliegue previo**: Backend en Render (`NODE_ENV` / HTTPS acoplado a env `RENDER`), Frontend en Vercel (sin `vercel.json` ni headers de seguridad), Base en Supabase Free Tier, sin CI/CD ni healthchecks.
* **Arquitectura DevOps agregada**:
  * **GitHub Actions CI** ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)): bloquea credenciales/archivos prohibidos en git y ejecuta Jest + `nest build` + Karma `ChromeHeadlessCI` + `ng build` en cada push/PR.
  * **Cron Externo Resiliente** ([`.github/workflows/expire-buy-groups-cron.yml`](../.github/workflows/expire-buy-groups-cron.yml)): ejecuta todos los días a las `00:05 ART` (`5 3 * * * UTC`) con reintentos para tolerar hibernación de Render Free y autenticación por `X-Cron-Secret` (`timingSafeEqual`) sobre `POST /buy-groups/internal/expire`.
  * **Manifiestos reproducibles**: [`render.yaml`](../render.yaml), [`frontend/vercel.json`](../frontend/vercel.json), [`backend/Dockerfile`](../backend/Dockerfile), [`docker-compose.yml`](../docker-compose.yml) (Postgres 17 + Mailpit para emails locales).
  * **Recomendación operativa Free Tier**: Si el backend sigue en Render Free (hiberna tras 15m y pausa crons internos) y Supabase Free (pausa por 7 días de inactividad), o bien migrar el API a **Render Starter ($7/mes)** / **Fly.io** / **Railway**, o mantener activo el workflow externo de cron + `/health`.

### C. ¿Conviene cambiar el stack?
**No.** Re-escribir NestJS 11 + Prisma 6 + Angular 20 + Ionic 8 sería innecesariamente costoso para un TFI y el stack actual es sólido, tipado y cohesivo. El cuello de botella no era el stack sino la falta de desacoplamiento por puertos, seguridad en bordes/pagos, cobertura de tests y la jaula visual de `430px`. Con las correcciones aplicadas no hace falta cambiar de framework.

### D. ¿El frontend limitaba la UX/UI y es correcto el enfoque / plataforma por rol?
* **Por qué limitaba antes**: [`app.component.html`](../frontend/src/app/app.component.html) encerraba toda la aplicación en `max-w-[430px] rounded-[32px]`, obligando a Administradores y Nodos a operar dashboards, tablas logísticas, importaciones CSV y mapas dentro de un marco de teléfono incluso en monitores 1080p+. Además `theme/variables.scss` estaba vacío.
* **Enfoque mejorado**:
  * **`CLIENTE`**: PWA responsive + Capacitor-ready (`mobile-first` compacto en celular, hasta `max-w-5xl` con grilla de 2→4 columnas en escritorio). Excelente encaje para vecino que compra desde el teléfono y muestra el QR en el punto de retiro.
  * **`NODO`**: PWA móvil/tablet/desktop (`max-w-7xl`) ideal porque el coordinador opera tanto desde PC de escritorio como caminando con el celular para entregar bolsas (ahora con scanner QR + fallback manual si la cámara falla).
  * **`ADMIN`**: Backoffice web desktop-first (`max-w-7xl` con grillas de 2/3 columnas en gráficos, nodos, productos y logística) servido desde el mismo código Angular con `NoPreloading` por rol.

---

## 4. Plan de Pasaje a `main` y Migración Segura a Producción (Orden Estricto)

> [!CAUTION]
> **NO hacer deploy del nuevo backend antes de ejecutar el paso 2 y paso 3.** La columna `public.profiles.withdrawal_otp` en producción mide actualmente `VARCHAR(6)`, pero el backend endurecido guarda un hash **HMAC-SHA256 hex de 64 caracteres**. Si el backend nuevo corre antes del `ALTER TABLE`, generar un PIN fallará con error controlado `P2000`.

### Paso 1 — Rotación de Secretos Comprometidos (Obligatorio antes/durante la migración)
Como el historial de `main` contuvo credenciales reales en commits anteriores al endurecimiento (Issue #1):
1. **Mercado Pago**: revocar y regenerar `MERCADO_PAGO_ACCESS_TOKEN` en el panel de Desarrolladores de Mercado Pago (la Public Key `APP_USR-...` en frontend es pública por diseño, solo rotar el `ACCESS_TOKEN` privado).
2. **Certificados y claves**: los certificados en `backend/ssl/` fueron eliminados del árbol actual; no reutilizarlos jamás.
3. *(Recomendado antes de entregar o publicar el repo)* Limpiar el historial de Git en una copia coordinada con `git filter-repo` eliminando `backend/test_mp_capture.js`, `backend/test_mp_preauth.js`, `backend/scratch/` y `backend/ssl/` tras haber rotado las credenciales.

### Paso 2 — Aplicar Migración SQL de Seguridad en Supabase
1. Abrir **Supabase SQL Editor** sobre el proyecto de producción.
2. Copiar y ejecutar completo el script idempotente:
   * [`supabase/migrations/20261218000000_security_rls_indexes_hardening.sql`](../supabase/migrations/20261218000000_security_rls_indexes_hardening.sql)
3. Verificar que ejecute sin errores (`COMMIT` exitoso):
   * Amplía `public.profiles.withdrawal_otp` a `VARCHAR(64)`.
   * Elimina políticas PostgREST permisivas de escritura en `buy_groups`, `group_orders` y `user_cards`.
   * Corrige políticas `ADMIN` a mayúsculas y agrega RLS en `categories` y `account_deletion_requests`.
   * Blinda funciones `SECURITY DEFINER` (`search_path = ''` + `REVOKE EXECUTE`).
   * Sincroniza `check_group_orders_status` añadiendo `'FINALIZED'` y crea 8 índices B-tree faltantes.

### Paso 3 — Configurar Variables de Entorno y Secretos
1. **Render (`redeco-api`)**:
   * `NODE_ENV=production`
   * `BYPASS_PAYMENTS=false`
   * `ENABLE_SWAGGER=false`
   * `ENABLE_LOCAL_HTTPS=false`
   * `AUTH_PROVIDER=supabase`
   * `STORAGE_DRIVER=external-url`
   * `ALLOWED_ORIGINS=https://<tu-dominio-vercel>`
   * `DATABASE_URL` y `DIRECT_URL` (pooler Supabase)
   * `SUPABASE_URL` y `SUPABASE_JWT_SECRET`
   * `MERCADO_PAGO_ACCESS_TOKEN` (**nuevo token rotado**)
   * `OTP_HASH_SECRET` (cadena aleatoria >= 32 bytes, ej. `openssl rand -hex 32`)
   * `CRON_SECRET` (cadena aleatoria >= 32 bytes compartida con GitHub Actions)
   * Credenciales SMTP (`MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`)
2. **GitHub Repository Secrets** (para `.github/workflows/expire-buy-groups-cron.yml`):
   * `BACKEND_URL=https://redeco-api.onrender.com`
   * `CRON_SECRET=<mismo valor configurado en Render>`
3. **Vercel (`frontend`)**:
   * Root Directory: `frontend` (usa [`frontend/vercel.json`](../frontend/vercel.json) y [`frontend/.npmrc`](../frontend/.npmrc)).

### Paso 4 — Merge a `main`, Deploy y Smoke Tests
1. Auditar diferencias con `git diff main..feat/e2e-audit-architecture-hardening`.
2. Hacer merge a `main` y disparar CI + deploys automáticos en Render y Vercel.
3. Verificar post-deploy:
   * `GET https://redeco-api.onrender.com/health` → `200 {"status":"ok",...}`
   * `GET https://redeco-api.onrender.com/health/ready` → `200 {"status":"ok","database":"connected",...}`
   * Login como `ADMIN` (verificar tablero responsive + productos con `stock = 0` visibles).
   * Login como `NODO` (verificar estadísticas + logout redirige a `/login`).
   * Login como `CLIENTE` (verificar catálogo, QR de retiro **sin PIN embebido**, y PIN de 6 dígitos en pantalla).
   * Disparo manual `workflow_dispatch` de `.github/workflows/expire-buy-groups-cron.yml` → debe retornar HTTP `200`.

### Paso 5 — Plan de Rollback
* Si la app fallara tras mergear: revertir `main` con `git revert -m 1 <merge-commit>` para restaurar el código anterior en Render y Vercel.
* En la base de datos: `VARCHAR(64)` e índices/RLS de `20261218000000_security_rls_indexes_hardening.sql` son compatibles hacia atrás con el backend previo (salvo si el cliente intentara usar PostgREST directo para pagos, lo cual nunca debe rehabilitarse). Solo el rollback de `OTP` de 6 dígitos no es necesario mientras `main` no se devuelva a código viejo de PINs planos.
