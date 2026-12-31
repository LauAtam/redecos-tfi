# Runbook Local de Rotación de Secretos y Limpieza de Historial — Redeco

> [!CAUTION]
> **Hallazgo extra al inspeccionar el historial para `git filter-repo`**: en el commit `e305c2b` (borrados después en `47626c8`) también quedaron grabados `backend/.env.development` y `backend/.env.production` con **credenciales reales de Supabase** (`DATABASE_URL`, `DIRECT_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_JWT_SECRET`).
> Además del token de Mercado Pago, conviene rotar también en Supabase:
> * **Project Settings → Database → Reset database password** (actualiza `DATABASE_URL` y `DIRECT_URL`).
> * **Project Settings → API / JWT Keys** (rotar Service Role Key y JWT Secret).

Este documento **no contiene secretos reales**: es la guía operativa local para remediar los leaks históricos (Issue [#1](https://github.com/LauAtam/redecos-tfi/issues/1) + commit `e305c2b`) y dejar listos Render, GitHub Actions y Vercel antes del merge a `main`.

---

## Inventario de paths históricos a purgar

Todos estos archivos ya no existen en el árbol actual de `feat/e2e-audit-architecture-hardening`, pero siguen presentes en commits antiguos de `origin`:

1. `backend/test_mp_capture.js` (introducido en `91637d7`, borrado en `ff253e4`)
2. `backend/test_mp_preauth.js` (introducido en `91637d7`, modificado en `1365a2c`, borrado en `ff253e4`)
3. `backend/scratch/` (introducido en `65b5d83` / `1365a2c`, borrado en `ff253e4`)
4. `backend/ssl/` (introducido en `1365a2c`, modificado en `ca441c9`, borrado en `ff253e4`)
5. `backend/.env.development` (introducido en `e305c2b`, borrado en `47626c8`)
6. `backend/.env.production` (introducido en `e305c2b`, borrado en `47626c8`)

---

## Paso 1 — Confirmar el proyecto activo de Supabase

Usar **exclusivamente** el proyecto productivo verificado sano:

* **Proyecto**: `redecos-db`
* **Project Ref / ID**: `tddzhhtzveqbatmqtjon`
* **URL**: `https://tddzhhtzveqbatmqtjon.supabase.co`

> No aplicar cambios sobre `redecos-db-dev`.

---

## Paso 2 — Rotar credenciales de Mercado Pago

Aplicación verificada en el panel: **`REDECOS-TFI`** (AppID `4752904031108357`, producto **Checkout API — payments**, homologada).

1. Ir a **Mercado Pago Developers → Tus integraciones → `REDECOS-TFI`**.
2. Seleccionar el entorno **Producción** → **Credenciales**.
3. En el par **Public Key / Access Token**, abrir el menú de tres puntos (`⋮`) → **Renovar** → **Renovar ahora**.
   * Según la documentación oficial, **se renuevan ambas credenciales del par juntas**.
   * El **nuevo Access Token** va **únicamente en Render** (`MERCADO_PAGO_ACCESS_TOKEN`).
   * La **nueva Public Key** debe actualizarse en `frontend/src/environments/environment.prod.ts` (y `environment.ts` si corresponde).

---

## Paso 3 — Rotar credenciales de Supabase (`redecos-db`)

En el dashboard del proyecto `tddzhhtzveqbatmqtjon`:

1. **Project Settings → Database → Reset database password**
   * Generar una contraseña nueva y actualizar `DATABASE_URL` (pooler transaccional `6543` con `?pgbouncer=true`) y `DIRECT_URL` (conexión directa `5432`).
2. **Project Settings → API / JWT Keys**
   * Rotar la **Service Role Key** (no se usa en el backend actual tras quitar `@supabase/supabase-js`, pero quedó expuesta en `e305c2b`).
   * Rotar el **JWT Secret** y copiar el nuevo valor en `SUPABASE_JWT_SECRET` en Render.

---

## Paso 4 — Limpiar el historial Git con `git filter-repo` (clon aislado)

> No ejecutar `git filter-repo` dentro de un worktree enlazado. Hacerlo siempre en un clon espejo/temporal aparte.

```powershell
# 1. Instalar git-filter-repo (requiere Python/pip)
pip install git-filter-repo

# 2. Clonar en una carpeta temporal limpia
git clone --no-local C:\Users\Lautaro\dev\personal\redecos-tfi C:\temp\redeco-clean
cd C:\temp\redeco-clean

# 3. Purgar los 6 paths en todo el historial
git filter-repo --invert-paths `
  --path backend/test_mp_capture.js `
  --path backend/test_mp_preauth.js `
  --path backend/scratch `
  --path backend/ssl `
  --path backend/.env.development `
  --path backend/.env.production `
  --force

# 4. Verificar que no quede ningún rastro
git log --all --oneline -- backend/test_mp_capture.js backend/test_mp_preauth.js backend/scratch backend/ssl backend/.env.development backend/.env.production

# 5. (Solo cuando estés listo para sobrescribir GitHub)
# git remote add origin https://github.com/LauAtam/redecos-tfi.git
# git push origin --force --all
# git push origin --force --tags
```

Después de hacer `push --force`, como trabajás solo en el repo, resincronizá tu clon local (`C:\Users\Lautaro\dev\personal\redecos-tfi`) con `git fetch origin` y `git reset --hard origin/<rama>` (o recloná desde cero).

---

## Paso 5 — Generar secretos internos nuevos

Ejecutar en PowerShell (no requiere `openssl`):

```powershell
node -e "console.log('OTP_HASH_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
```

---

## Paso 6 — Plantilla `.env` para Render (`Add from .env`)

En **Render Dashboard → `redeco-api` → Environment → Add from .env**, pegar este bloque completando los placeholders `<...>`:

```env
NODE_ENV=production
PORT=3000
BYPASS_PAYMENTS=false
ENABLE_SWAGGER=false
ENABLE_LOCAL_HTTPS=false
AUTH_PROVIDER=supabase
STORAGE_DRIVER=external-url
ALLOWED_ORIGINS=https://<tu-dominio-vercel>.vercel.app
DATABASE_URL=<pooler-url-supabase-con-password-rotada>
DIRECT_URL=<direct-url-supabase-con-password-rotada>
SUPABASE_URL=https://tddzhhtzveqbatmqtjon.supabase.co
SUPABASE_JWT_SECRET=<jwt-secret-rotado-de-supabase>
MERCADO_PAGO_ACCESS_TOKEN=<nuevo-access-token-de-produccion-mp>
MERCADO_PAGO_WEBHOOK_SECRET=<secret-completo-del-webhook-de-mercado-pago>
# Opcional: mantener un segundo secret durante rotación sin downtime o pruebas con app espejo (borrar al salir a prod)
MERCADO_PAGO_WEBHOOK_SECRET_SECONDARY=<opcional-secret-secundario-webhook-mp>
OTP_HASH_SECRET=<hex-64-chars-generado-con-node>
CRON_SECRET=<hex-64-chars-generado-con-node>
# Render Free bloquea puertos SMTP salientes (25/465/587); usar Brevo HTTP API (puerto 443)
BREVO_API_KEY=<xkeysib-...>
MAIL_FROM="Redeco" <tu-mail-verificado-en-brevo>
# Fallback SMTP solo para entornos locales (ej. Mailpit) o hosts que permitan puerto 587
MAIL_HOST=<opcional-smtp-host>
MAIL_PORT=587
MAIL_USER=<opcional-smtp-user>
MAIL_PASS=<opcional-smtp-pass>
```

> **Nota Brevo**: usar el **API Key** (`xkeysib-...`) en Doppler `redeco/prd` (`BREVO_API_KEY`) para Render Free, y el **SMTP Key** (`xsmtpsib-...` + SMTP Login) en **Supabase Auth → SMTP Settings** (`smtp-relay.brevo.com:587`).

### GitHub Actions Secrets (`Settings → Secrets and variables → Actions`)

* `BACKEND_URL` = `https://redeco-api.onrender.com` *(sin barra final)*
* `CRON_SECRET` = *(exactamente el mismo valor cargado en Render)*

### Vercel (`frontend`)

* No requiere variables `.env` nuevas: Angular compila con `frontend/src/environments/environment.prod.ts`.
* Solo verificar en **Settings → General → Root Directory** que diga `frontend`.

---

## Paso 7 — Migración SQL antes del merge a `main`

Ejecutar en el **SQL Editor** de `redecos-db` (`tddzhhtzveqbatmqtjon`) el script completo `supabase/migrations/20261218000000_security_rls_indexes_hardening.sql` **antes** de desplegar el nuevo backend (amplía `public.profiles.withdrawal_otp` de `VARCHAR(6)` a `VARCHAR(64)`).

---

## Recomendación: Gestor centralizado de secretos

Para no editar `.env` ni duplicar secretos entre Render, Vercel, GitHub Actions y tu PC, conviene centralizarlos en un gestor con sincronización nativa (tier gratuito suficiente para un TFI):

* **Doppler** o **Infisical** (ambos permiten un único vault por proyecto/entorno — `dev`, `prod` — y sincronizan automáticamente variables hacia Render, Vercel y GitHub Actions).
