import { environment } from '../environments/environment';
import { BuyGroup, GroupOrder, Nodo, Producto, UserCard } from '../app/core/models/auth.models';
import {
  ADMIN_STATS,
  BUY_GROUPS,
  CARDS,
  CATEGORIES,
  MY_ORDERS,
  NODES,
  NODE_STATS,
  PRODUCTS,
  PROFILES,
  READY_NEIGHBORS,
  SAVINGS_STATS,
} from './fixtures';
import { getMockRole, mockProfileRole } from './mock-auth.provider';

interface RouteContext {
  url: URL;
  params: string[];
  body: any;
}
interface RouteResult {
  status?: number;
  body?: unknown;
}
type Handler = (ctx: RouteContext) => RouteResult | Promise<RouteResult>;

const products: Producto[] = structuredClone(PRODUCTS);
const nodes: Nodo[] = structuredClone(NODES);
const groups: BuyGroup[] = structuredClone(BUY_GROUPS);
const orders: GroupOrder[] = structuredClone(MY_ORDERS);
const cards: UserCard[] = structuredClone(CARDS);

const notFound = (message: string): RouteResult => ({ status: 404, body: { message } });

function currentProfile() {
  const role = mockProfileRole() ?? 'CLIENTE';
  const profile = { ...PROFILES[role] };
  if (getMockRole() === 'nonode') delete profile.default_node_id;
  return profile;
}

const routes: Array<[string, RegExp, Handler]> = [
  // Perfil y tarjetas
  ['GET', /^\/profiles\/me$/, () => ({ body: currentProfile() })],
  ['PATCH', /^\/profiles\/me$/, ({ body }) => ({ body: { ...currentProfile(), ...body } })],
  ['GET', /^\/profiles\/me\/savings-stats$/, () => ({ body: SAVINGS_STATS })],
  ['POST', /^\/profiles\/me\/delete-account$/, () => ({ status: 204 })],
  ['GET', /^\/profiles\/cards$/, () => ({ body: cards })],
  [
    'POST',
    /^\/profiles\/cards$/,
    () => {
      const card: UserCard = { id: `card-${cards.length + 1}`, profile_id: 'mock-cliente', card_id: `mp-card-${cards.length + 1}`, last_four: '5619', brand: 'visa', expiration_mo: 11, expiration_yr: 2030, created_at: new Date().toISOString() };
      cards.push(card);
      return { status: 201, body: card };
    },
  ],
  [
    'DELETE',
    /^\/profiles\/cards\/(.+)$/,
    ({ params }) => {
      const index = cards.findIndex((c) => c.id === params[0]);
      if (index >= 0) cards.splice(index, 1);
      return { status: 204 };
    },
  ],
  ['GET', /^\/profiles\/([^/]+)$/, ({ params }) => ({ body: { ...PROFILES.CLIENTE, id: params[0] } })],

  // Nodos
  ['GET', /^\/nodes$/, () => ({ body: nodes })],
  [
    'POST',
    /^\/nodes$/,
    ({ body }) => {
      const created: Nodo = { ...body, id: `node-${nodes.length + 1}`, participants_count: 0 };
      nodes.unshift(created);
      return { status: 201, body: created };
    },
  ],
  ['GET', /^\/nodes\/ready-orders$/, () => ({ body: READY_NEIGHBORS })],
  [
    'GET',
    /^\/nodes\/client-orders\/(.+)$/,
    ({ params }) => ({ body: READY_NEIGHBORS.find((n) => n.profileId === decodeURIComponent(params[0]))?.orders ?? [] }),
  ],
  ['GET', /^\/nodes\/([^/]+)\/dashboard-stats$/, () => ({ body: NODE_STATS })],
  ['POST', /^\/nodes\/generate-withdrawal-otp$/, () => ({ body: { otp: '482913', expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), orders: [ { id: 'ord-w1', productName: 'Agua mineral sin gas 2 l', quantity: 2, nodeName: 'Nodo Centro' }, { id: 'ord-w2', productName: 'Yerba mate suave 1 kg', quantity: 1, nodeName: 'Nodo Centro' } ] } })],
  ['POST', /^\/nodes\/confirm-delivery$/, () => ({ body: { success: true } })],
  [
    'PATCH',
    /^\/nodes\/([^/]+)$/,
    ({ params, body }) => {
      const index = nodes.findIndex((n) => n.id === params[0]);
      if (index < 0) return notFound('Nodo no encontrado');
      nodes[index] = { ...nodes[index], ...body };
      return { body: nodes[index] };
    },
  ],
  [
    'DELETE',
    /^\/nodes\/([^/]+)$/,
    ({ params }) => {
      const index = nodes.findIndex((n) => n.id === params[0]);
      if (index >= 0) nodes.splice(index, 1);
      return { status: 204 };
    },
  ],

  // Catálogo
  ['GET', /^\/products\/categories$/, () => ({ body: CATEGORIES })],
  ['POST', /^\/products\/import$/, () => ({ body: { importedCount: 12, categoriesCreated: 2 } })],
  [
    'GET',
    /^\/products$/,
    ({ url }) => {
      const search = (url.searchParams.get('search') ?? '').toLowerCase();
      const category = url.searchParams.get('categoryId');
      return {
        body: products.filter(
          (p) => (!search || p.name.toLowerCase().includes(search)) && (!category || p.category_id === category),
        ),
      };
    },
  ],
  [
    'POST',
    /^\/products$/,
    ({ body }) => {
      const created: Producto = { ...body, id: `p-${products.length + 1}` };
      products.unshift(created);
      return { status: 201, body: created };
    },
  ],
  [
    'PATCH',
    /^\/products\/([^/]+)$/,
    ({ params, body }) => {
      const index = products.findIndex((p) => p.id === params[0]);
      if (index < 0) return notFound('Producto no encontrado');
      products[index] = { ...products[index], ...body };
      return { body: products[index] };
    },
  ],
  [
    'DELETE',
    /^\/products\/([^/]+)$/,
    ({ params }) => {
      const index = products.findIndex((p) => p.id === params[0]);
      if (index >= 0) products.splice(index, 1);
      return { status: 204 };
    },
  ],

  // Bultos (grupos de compra) y pedidos
  ['GET', /^\/buy-groups\/my-orders$/, () => ({ body: orders })],
  ['GET', /^\/buy-groups\/active$/, ({ url }) => ({ body: groups.filter((g) => g.status === 'OPEN' && (!url.searchParams.get('nodeId') || g.nodeId === url.searchParams.get('nodeId'))) })],
  [
    'GET',
    /^\/buy-groups$/,
    ({ url }) => {
      const status = url.searchParams.get('status');
      const nodeId = url.searchParams.get('nodeId');
      const productId = url.searchParams.get('productId');
      return {
        body: groups.filter(
          (g) => (!status || g.status === status) && (!nodeId || g.nodeId === nodeId) && (!productId || g.productId === productId),
        ),
      };
    },
  ],
  [
    'POST',
    /^\/buy-groups\/join$/,
    ({ body }) => {
      const target = groups.find((g) => g.productId === body?.productId && g.status === 'OPEN') ?? groups[0];
      const created: GroupOrder = {
        id: `ord-${orders.length + 1}`,
        group_id: target.id,
        profile_id: 'mock-cliente',
        quantity: body?.quantity ?? 1,
        unit_price: target.product?.price ?? 0,
        status: 'PAYMENT_HELD',
        created_at: new Date().toISOString(),
        group: { id: target.id, status: target.status, target_size: target.targetSize, product: target.product, node: target.node },
      };
      orders.unshift(created);
      return { status: 201, body: created };
    },
  ],
  ['POST', /^\/buy-groups\/consolidate$/, () => ({ body: { success: true } })],
  [
    'PATCH',
    /^\/buy-groups\/([^/]+)\/status$/,
    ({ params, body }) => {
      const group = groups.find((g) => g.id === decodeURIComponent(params[0]));
      if (!group) return notFound('Bulto no encontrado');
      group.status = body?.status ?? group.status;
      return { body: group };
    },
  ],

  // Administración
  ['GET', /^\/admin\/dashboard-stats$/, () => ({ body: ADMIN_STATS })],
];

/** Intercepta `fetch` hacia la API configurada y responde con datos de ejemplo. El resto pasa de largo. */
export function installMockApi(latencyMs = 120): void {
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!rawUrl.startsWith(environment.apiUrl)) {
      return realFetch(input, init);
    }

    const url = new URL(rawUrl);
    const path = url.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined;

    const match = routes.find(([m, pattern]) => m === method && pattern.test(path));
    let result: RouteResult;
    if (match) {
      const params = (match[1].exec(path) ?? []).slice(1);
      result = await match[2]({ url, params, body });
    } else {
      console.warn(`[mock-api] sin ruta: ${method} ${path}`);
      result = notFound(`[mock-api] sin ruta: ${method} ${path}`);
    }

    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    const status = result.status ?? 200;
    const hasBody = status !== 204 && result.body !== undefined;
    return new Response(hasBody ? JSON.stringify(result.body) : null, {
      status,
      headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    });
  };
}
