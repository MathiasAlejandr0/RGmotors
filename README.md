<div align="center">

<img src="public/logo.png" alt="RG Motors" width="220" />

# RG Motors — Plataforma de autos usados

**Sitio web y panel de administración para la automotora RG Motors (Puerto Montt, Chile).**
Catálogo sincronizado con Google Sheets y Drive, simulador de crédito referencial Autofin,
solicitudes de reserva y prueba de manejo (sin pago online), comparador, catálogo PDF y CRM de leads.

<br/>

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-multi--tenant-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)

</div>

---

## Stack

| Capa | Tecnología |
|------|------------|
| App | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 3 |
| Catálogo | Supabase (`catalog_vehicles`, multi-tenant `rg-motors` / `unidades-chile`) con respaldo en Vercel KV / JSON local |
| Estado y sesiones | Vercel KV (Upstash Redis): leads, credenciales admin, época de sesión, rate limit |
| Fotos y 360° | Vercel Blob (CDN) + sincronización desde Google Drive (OAuth) |
| Inventario | Google Sheets (pestañas por tenant) → sync diario por cron y webhook |
| PDF | `@react-pdf/renderer` (catálogo descargable) |
| Email | Resend (opcional, notificación de leads) |
| Tests | Vitest (unitarios) · Playwright (E2E) |
| Hosting | Vercel (cron diario configurado en `vercel.json`) |

> **No hay contrato Transbank/WebPay.** La reserva web es una **solicitud** (`Pendiente`); el abono se coordina en tienda o por WhatsApp.

---

## Funcionalidades

**Sitio público** (`app/(site)`)
- Home con destacados, catálogo con filtros y ficha de vehículo (galería, 360°, specs técnicas).
- Solo se muestran autos publicables: no borradores, vendidos, "En preparación" ni sin precio. La patente nunca se expone.
- Simulador de crédito referencial Autofin (pie, plazo, CAE) con tabla de tasas que se actualiza por CI.
- Solicitud de reserva, prueba de manejo, tasación (trade-in), alertas de precio y contacto.
- Comparador, catálogo PDF y páginas legales (`/privacidad`, `/terminos`, `/aviso-credito`, `/cookies`).

**Panel admin** (`/admin`)
- Inventario con editor de vehículos, gestor de fotos (HEIC → JPEG, portada, frames 360°).
- Sincronización manual con Google Sheets y Drive, más métricas de tráfico y telemetría.
- CRM de leads (créditos, reservas, pruebas de manejo, tasaciones, contactos).

**Seguridad**
- Sesión admin con cookie firmada y **revocación**: logout o cambio de clave incrementan la época de sesión y los tokens viejos dejan de valer.
- Sin credenciales por defecto: si no hay credenciales guardadas, el login falla cerrado (inicializar con `scripts/reset-admin-password.mjs`).
- Cron y webhook **fail-closed**: exigen `CRON_SECRET` / `INVENTORY_SYNC_SECRET` (≥16 caracteres) por `Authorization: Bearer`.
- Rate limit distribuido en KV (fail-closed en login en producción); IP del cliente tomada de `cf-connecting-ip` / `x-real-ip` / último hop.
- Política de API en `lib/auth/apiAccess.ts`: los POST de leads son públicos y los GET con datos personales exigen admin.
- Validación de `sheetId` y allowlist de hosts para descargas de hojas e imágenes del PDF; headers de seguridad y CSP en `vercel.json`.

---

## Puesta en marcha

```bash
npm install
cp .env.example .env.local   # completar valores (nunca commitear .env.local)
npm run dev                  # http://localhost:3000
```

Producción local: `npm run build && npm start`.

### Scripts

| Script | Descripción |
|--------|-------------|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run lint` / `lint:fix` | ESLint |
| `npm run test` | Vitest (unitarios) |
| `npm run test:e2e` | Playwright |
| `npm run test:all` | lint + unit + e2e |
| `npm run drive:oauth` | Obtiene el refresh token de Google Drive (se guarda solo en `.env.local`) |
| `npm run autofin:scrape` / `autofin:generate` | Actualiza la tabla de tasas Autofin |
| `npm run spin:video` | Convierte un video en frames 360° |

Otros utilitarios en `scripts/` (migración del catálogo a Supabase, auditoría Sheet/Drive, carga de fotos a Blob, reset de clave admin). Todos leen credenciales de `.env.local`.

---

## Variables de entorno

Ver [`.env.example`](.env.example). Solo nombres; los valores van en `.env.local` o en Vercel.

| Variable | Uso |
|----------|-----|
| `ADMIN_SESSION_SECRET` | Firma de la cookie de sesión admin |
| `CRON_SECRET` | Autoriza `/api/cron/*` (y el webhook si no hay uno propio) |
| `INVENTORY_SYNC_SECRET` | Opcional, secreto propio del webhook `/api/webhooks/inventory-sync` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Vercel KV / Upstash (obligatorio en producción) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob para fotos y 360° |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Catálogo en Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor / scripts de migración |
| `GOOGLE_SHEET_ID` | Hoja de inventario |
| `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `DRIVE_PHOTOS_FOLDER_ID` | Sync de fotos desde Drive |
| `NEXT_PUBLIC_SITE_URL` | URL canónica |
| `RESEND_API_KEY`, `EMAIL_FROM`, `NOTIFY_EMAIL` | Email de leads (opcional) |
| `COMPANY_RUT`, `COMPANY_LEGAL_NAME`, `COMPANY_EMAIL` | Datos legales de la empresa |

---

## Despliegue (Vercel)

1. Importar el repo en Vercel y cargar las variables de entorno de producción.
2. Conectar KV (Upstash) y Blob al proyecto.
3. El cron de `vercel.json` llama a `/api/cron/sync` a las 11:00 UTC (RG Motors) y a las 12:00 UTC (Unidades Chile) con `Authorization: Bearer CRON_SECRET`.
4. Inicializar las credenciales admin con `node scripts/reset-admin-password.mjs` (usa el KV de producción definido en `.env.local`).

CI: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) corre lint + Vitest + Playwright en `main`; [`autofin-rates.yml`](.github/workflows/autofin-rates.yml) actualiza las tasas.

---

## Estructura

```
app/(site)/        Sitio público, ficha, reserva, prueba de manejo, legales
app/admin/         Panel de administración
app/api/           API: leads, auth, vehicles, photos, cron, webhooks, track…
components/        UI pública y del panel (components/admin)
lib/auth/          Sesión, revocación, auth de máquina y política de API
lib/finance/       Motor de simulación Autofin
lib/server/        Stores (KV/JSON/Supabase), sync Sheets/Drive, rate limit, notify
lib/vehicles/      Catálogo público, campos públicos, portadas, specs
lib/supabase/      Cliente Supabase
supabase/          Migraciones SQL (hub multi-tenant e inventario)
scripts/           Utilitarios de datos y operación
docs/              Alcance, roadmap, seguridad, operación y Supabase
e2e/               Tests Playwright
```

## Documentación

| Documento | Contenido |
|-----------|-----------|
| [`docs/ESTADO-Y-ALCANCE.md`](docs/ESTADO-Y-ALCANCE.md) | Qué está hecho y qué no (incluida la posición sobre WebPay) |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Roadmap priorizado |
| [`docs/SEGURIDAD.md`](docs/SEGURIDAD.md) | Hardening de producción |
| [`docs/OPS-RENDIMIENTO.md`](docs/OPS-RENDIMIENTO.md) | Volumen, Blob, KV, Cloudflare, 360° |
| [`docs/GO-LIVE-CHECKLIST.md`](docs/GO-LIVE-CHECKLIST.md) | Checklist de salida a producción |
| [`docs/SUPABASE-MULTITENANT.md`](docs/SUPABASE-MULTITENANT.md) | Tenants, catálogo y migraciones en Supabase |

---

## Autor

Proyecto para **RG Motors** por [**MathiasAlejandr0**](https://github.com/MathiasAlejandr0).