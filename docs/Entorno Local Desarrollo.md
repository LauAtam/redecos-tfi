# Entorno Local de Desarrollo — Redeco

Esta guía explica cómo desarrollar y probar **Redeco** 100% en local usando **Supabase CLI + Docker** (sin tocar producción `redecos-db`) y el **modo prueba oficial de Mercado Pago** (sin `BYPASS_PAYMENTS`).

## 1. Requisitos previos
- Docker Desktop activo.
- Supabase CLI (`supabase --version`).
- Node.js 22+.

## 2. Servicios locales y puertos
Al ejecutar `supabase start`, se levantan:

| Servicio | URL / Puerto | Uso |
| --- | --- | --- |
| Supabase API / Auth (GoTrue) | `http://127.0.0.1:54321` | `supabaseUrl` del frontend y `SUPABASE_URL` del backend |
| PostgreSQL 17 | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | `DATABASE_URL` y `DIRECT_URL` |
| Supabase Studio | `http://127.0.0.1:54323` | Inspección visual de tablas y usuarios |
| Mailpit (UI web) | `http://127.0.0.1:54324` | Bandeja donde caen los OTP de registro y mails del backend |
| Mailpit (SMTP) | `127.0.0.1:54325` | `MAIL_HOST` / `MAIL_PORT` para Nodemailer |

Comandos útiles:
- Iniciar: `supabase start`
- Resetear DB y volver a correr migraciones + `seed.sql`: `supabase db reset`
- Detener: `supabase stop`
- Ver URLs y claves locales: `supabase status`

## 3. Configuración de `backend/.env` (o Doppler `dev`)
Copiá [`backend/.env.example`](../backend/.env.example) a `backend/.env` (archivo ignorado por Git):
- Verificá `DATABASE_URL` y `DIRECT_URL` apuntando a `127.0.0.1:54322`.
- Verificá `SUPABASE_URL="http://127.0.0.1:54321"` y dejá `SUPABASE_JWT_SECRET=""` (Supabase CLI local firma en `ES256` vía JWKS, igual que producción).
- Dejá `BREVO_API_KEY=""` y `MAIL_HOST="127.0.0.1"` / `MAIL_PORT=54325` para capturar todos los mails en Mailpit.
- Pegá tu **Access Token de prueba** (`APP_USR-...`) de la app `Redeco` en `MERCADO_PAGO_ACCESS_TOKEN` con `BYPASS_PAYMENTS=false`.
- Generá valores aleatorios para `CRON_SECRET` y `OTP_HASH_SECRET`.
- Si querés centralizarlo, podés cargar las mismas claves en una config **`dev`** dentro de Doppler (`redeco` → `dev`) y arrancar con `doppler run --config dev -- npm run start:dev`.

> **Importante:** nunca commitees `backend/.env` ni pegues tu Access Token en archivos versionados.

## 4. Levantar frontend y backend
Desde la raíz del repo:

```powershell
.\start-dev.ps1
```

Si otro contenedor o servicio local ya ocupa el puerto `3000`:

```powershell
.\start-dev.ps1 -ApiPort 3001
```

*(Si cambiás `-ApiPort`, recordá ajustar `apiUrl` en `frontend/src/environments/environment.ts` mientras probás, sin commitearlo.)*

## 5. Usuarios precargados (`supabase/seed.sql`)
Contraseña para todos: **`Redeco123!`**

| Email | Rol | Nodo por defecto |
| --- | --- | --- |
| `test_payer_9001@testuser.com` | `ADMIN` | Nodo Centro |
| `test_payer_8001@testuser.com` | `NODO` | Nodo Centro |
| `test_payer_1001@testuser.com` | `CLIENTE` | Nodo Centro |
| `test_payer_1002@testuser.com` | `CLIENTE` | Nodo Norte |

### ¿Por qué usan el formato `test_payer_<dígitos>@testuser.com`?
La API de **Customers/Cards** de Mercado Pago (`/v1/customers`) exige en modo prueba que el email del comprador cumpla el patrón `test_payer_[0-9]{1,10}@testuser.com`. Si usás un email común con credenciales de prueba, `/v1/customers` devuelve HTTP 400.

## 6. Tarjetas y escenarios de prueba de Mercado Pago (Argentina — MLA)
Con la **Public Key de prueba** (`frontend/src/environments/environment.ts`) y el **Access Token de prueba** (`backend/.env`), todo el flujo usa **Orders API (`/v1/orders`)** sin dinero real ni transferencias bancarias.

| Tipo | Marca | Número | CVV | Vencimiento |
| --- | --- | --- | --- | --- |
| Crédito (preautorización + captura manual) | Mastercard | `5031 7557 3453 0604` | `123` | `11/30` |
| Crédito (preautorización + captura manual) | Visa | `4509 9535 6623 3704` | `123` | `11/30` |
| Crédito | Amex | `3711 803032 57522` | `1234` | `11/30` |
| Débito (cobro inmediato) | Mastercard | `5287 3383 1025 3304` | `123` | `11/30` |
| Débito (cobro inmediato) | Visa | `4002 7686 9439 5619` | `123` | `11/30` |

Para simular distintos resultados, cambiá **Nombre y apellido del titular** (DNI: `12345678`):
- `APRO` → Pago / reserva aprobada.
- `OTHE` → Rechazado por error general.
- `FUND` → Importe insuficiente.
- `SECU` → Código de seguridad inválido.
- `EXPI` → Fecha de vencimiento inválida.
- `CALL` → Requiere autorización telefónica.
