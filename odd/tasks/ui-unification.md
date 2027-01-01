# UI unification (brand tokens + responsive polish)

Branch: `feat/design-tokens-unification` (base: `feat/mercadopago-webhooks-quality` @ 01dc3bd). Design source of truth: `DESIGN.md` (concept "El Almacen de Confianza").
Test runner: `cd frontend && npx ng test --watch=false --browsers=ChromeHeadlessCI`. Build: `npx ng build`.

## User request (verbatim, /goal)
Seguí con el resto de las vistas. Busca la forma de ver todas las vistas y todos los flujos, mockeando las cosas que sean necesarias u omitiendo los inicios de sesión, todo en un entorno local de desarrollo. Hasta que no pulas todas las vistas de la aplicación no pares, ese es tu goal, dejar la aplicación uniforme y responsive, por mas que sea mobile first también quiero que sea utilizable desde pc.
Mantene siempre buenas prácticas, se que esta aplicación tiene potencial y la UX/UI se puede mejorar x10 veces en todos los sentidos del desarrollo de interfaces.
Ya conoces el modelo de negocio, mientras no rompas nada de eso sos libre de replantear como está diseñada la UI por completo.

## Constraints
- Business model/flows must not break (roles CLIENTE/NODO/ADMIN, bulto lifecycle, PIN, QR, payments).
- AGENTS.md rules: reactive forms only, native control flow, granular Ionic imports, brand "Redeco" singular, no secrets.
- Mock harness must NOT ship in the production bundle (separate `mock` build configuration).
- Commits only when the user asks; push only when asked.

## Plan
- T1 mock harness: `src/dev-mocks/*` + `src/main.mock.ts` + angular.json `mock` config. Role via `?mockRole=admin|nodo|cliente|nonode|guest`.
- T2 capture script (all routes x 390/768/1280) and review.
- T3 migrate + polish by area: shared (header, modals, pipes) -> cliente/home tabs -> admin -> nodo leftovers -> legal/restricted/select-node.
- T4 final: tests 100% green, prod build, zero hardcoded brand hex in templates.

## Log
- 2027-01-01: login, register and nodo views already migrated to tokens (commits 3bd3ab7, 84dc8e1).

## Log (fase 2)
- Tokens aplicados a todas las vistas (hex, slate, estados, gráficos); locale es-AR; dock de navegación en desktop; pesos de títulos; placeholder de producto (faltaba el asset, 404).
- Verificado con capturas 390/768/1280 de 19 vistas + modales (producto, tarjeta, retiro, escáner, formulario nodo/producto). Tests 261/261, ng build OK.

## Sign-off por vista (390 / 768 / 1280, mock local)
Criterios: sin desborde horizontal, texto >= 11 px, sin errores de consola/red, tokens (sin hex/slate), moneda es-AR, mismo header/tarjeta/estados, usable en desktop.
- Publicas: login, register, terminos, faq, restricted: OK
- Cliente: select-node, home (productos/grupos/cuenta), mis-compras, modales producto/tarjeta/retiro: OK (campos seguros de MP no verificables en mock)
- Admin: dashboard, gestiones, perfil, productos (+form/detalle), nodos (+form), logistica: OK
- Nodo: dashboard, logistica (+escaner), estadisticas: OK
Pendiente fuera de alcance del mock: flujo de pago real con Sandbox; commits.

## Sign-off final (tras navegación superior en desktop)
Capturas 390/768/1280 de las 19 vistas + modales; auditoría automática (`audit.js`): sin desborde, sin texto < 11 px, sin errores de consola/red. 265 tests OK; builds prod y mock OK.
- Cambios estructurales: dashboard admin (finanzas en franja de KPIs en md+), navegación superior en md+ (cliente: pestañas bajo el header; admin: tab bar `slot=top`), dock inferior solo en móvil.
- Herramientas: `npm run start:mock` (puerto 4321) + `?mockRole=admin|nodo|cliente|nonode|guest`; SDK de Mercado Pago simulado solo en build `mock`.
- Fuera de alcance local: cobro real contra Sandbox (requiere backend + credenciales).

## Log – flow redesign (purchase + groups)
- Product modal: fixed sticky CTA footer (total + "Confirmar reserva"), single full-height sheet breakpoint (partial breakpoints clip ion-footer), 44px steppers, progressbar a11y, token colors.
- New `group-deadline.util.ts` (+spec): neutral >3h, amber <3h, red only in the last hour; replaces duplicated `getRemainingTimeText` in groups-tab and product-modal.
- Removed remaining raw `red-*` classes (groups-tab, account-tab, add-card-form, catalog-tab, mis-compras, select-node).
- Verified: 271/271 tests, prod + mock builds, audit clean at 390/768/1280.
- Mis compras: CTA shows ready count ("Retirar mis compras (N)") via `readyForPickupCount` (spec first), 44px status-help targets; swept all `bg-white` to `bg-surface` token. 271/271, builds + audit clean.
- Global: `ion-label h1-h3` weight needed !important (Ionic scoped selector won; computed weight was 400 in admin Gestiones cards). Verified computed 700.
- Mi cuenta: 2-column layout at lg (savings + pickup node | cards + options), mobile order unchanged; delete-card button 44px. 271/271, builds + audit clean.
- Charts: `configureChartDefaults()` (spec first) sets Outfit + ink-soft token for all Chart.js charts; called from the 3 chart components (not main.ts, to keep chart.js out of the initial bundle). 274/274.
- Catalog cards: retail (gondola) price struck through next to the group price, reinforcing the savings value prop; last `slate` class tokenized.
- Catalog loading: skeleton grid (motion-safe pulse, role=status) replaces spinner; spec added. Removed unused Ion imports (NG8113) in login, nodo-dashboard, catalog-tab. 275/275, no compiler warnings.
- Login: vertically centered on md+, neutral footer separator, aria-labels on inputs.
- Skeleton loading unified: catalog, groups tab, mis-compras (role=status, motion-safe pulse); specs added. 277/277.
- Pickup banner on Home (Productos/Grupos): "Tenés N compras listas para retirar" -> /cliente/mis-compras. Shared rule `order-pickup.util.ts` (spec first) now also feeds Mis compras. Specs first for util+component; home spec mock gained getMyOrders. 285/285.
- Nodo dashboard: "En Camino" and "Para Retirar" counters now open the matching logistics tab (`?tab=shipping|pickup`, validated against the allowed tabs; specs first). Verified end-to-end click in mock. 288/288.
- A11y pass with axe-core (WCAG 2.1 A/AA + best-practice, 390px, all scenes + modals; tool lives outside the repo): role-img-alt 167->0 via `watchDecorativeIcons` (aria-hidden on nameless ion-icon, spec first); aria-labels on icon-only buttons (password toggles, modal closes), modal aria-label, Leaflet marker titles, focusable horizontal scrollers, underlined in-text link, segment contrast (ink-soft), non-nested controls in nodo cards and bulto card. Remaining: Ionic-internal (`ion-content` scroll region, tab-bar landmark). 291/291.
- Groups tab empty state: shared `app-empty-state` with CTA to the catalog (`goToCatalog` -> /cliente/home?tab=products); `EmptyState` gained `actionIcon` (default refresh, backwards compatible). Specs first. 293/293. Not captured visually (mock always has groups).
- Removed "1./2./3." numbering from chart titles (nodo reports, account stats).
- Purchase modal desktop: 780px wide dialog, two columns (large product | group status, quantity, payment), sticky total+CTA footer; mobile unchanged. axe clean.
- Withdrawal credential modal desktop: 760px, two columns (PIN + QR | products + node), fits without scrolling; mobile unchanged. axe clean.
- New-card dialog desktop: 760px, card preview | fields two columns (add-card-form responsive, `card-modal` class on both host modals); card save flow re-verified in mock (3 secure fields, saves, no errors). axe clean.
- Form fields: Ionic outline fields share 12px radius; all form-control borders (outline fields, login/register, add-card, card select, MP secure fields) moved to ink-faint (4.76:1) to meet WCAG 1.4.11 non-text contrast (line was 1.23:1). axe: only Ionic-internal items remain.
- Stats modal desktop: 860px, savings curve full width + two breakdown charts side by side; mobile unchanged. Tests 293/293, axe 0 violations.
