/**
 * Datos de ejemplo para el entorno de mocks (`ng serve --configuration mock`).
 * Solo para desarrollo: este archivo no forma parte del bundle de producción.
 */
import {
  BuyGroup,
  Categoria,
  GroupOrder,
  Nodo,
  Producto,
  Profile,
  UserCard,
} from '../app/core/models/auth.models';

export type MockRole = 'ADMIN' | 'NODO' | 'CLIENTE';

const DAY = 86_400_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const endOfToday = () => {
  const d = new Date();
  d.setHours(23, 59, 59, 0);
  return d.toISOString();
};

/** Imagen de producto generada en línea para no depender de la red. */
const productImage = (label: string, hue: number) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="hsl(${hue},35%,92%)"/><circle cx="120" cy="104" r="52" fill="hsl(${hue},45%,62%)"/><text x="120" y="208" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle" fill="hsl(${hue},40%,28%)">${label}</text></svg>`,
  );

export const NODES: Nodo[] = [
  {
    id: 'node-centro',
    name: 'Nodo Centro',
    address: 'Obispo Trejo 242, Córdoba Capital',
    manager_name: 'Marcela Fernández',
    latitude: -31.4201,
    longitude: -64.1888,
    participants_count: 48,
    created_at: iso(-90 * DAY),
  },
  {
    id: 'node-nueva-cba',
    name: 'Nodo Nueva Córdoba',
    address: 'Bv. Illia 590, Nueva Córdoba',
    manager_name: 'Julián Torres',
    latitude: -31.4337,
    longitude: -64.1851,
    participants_count: 31,
    created_at: iso(-60 * DAY),
  },
  {
    id: 'node-alta-cba',
    name: 'Nodo Alta Córdoba',
    address: 'Av. Sabattini 1180, Alta Córdoba',
    manager_name: 'Sofía Ledesma',
    latitude: -31.4069,
    longitude: -64.1764,
    participants_count: 19,
    created_at: iso(-30 * DAY),
  },
];

export const CATEGORIES: Categoria[] = [
  { id: 'cat-almacen', name: 'Almacén' },
  { id: 'cat-limpieza', name: 'Limpieza' },
  { id: 'cat-perfumeria', name: 'Perfumería' },
  { id: 'cat-bebidas', name: 'Bebidas' },
];

const cat = (id: string) => CATEGORIES.find((c) => c.id === id)!;

export const PRODUCTS: Producto[] = [
  { id: 'p-yerba', name: 'Yerba mate suave 1 kg', description: 'Yerba mate con palo, estacionamiento natural.', price: 3150, bulk_size: 10, retail_price: 4200, stock: 120, category_id: 'cat-almacen', categories: cat('cat-almacen'), image_url: productImage('Yerba', 95) },
  { id: 'p-aceite', name: 'Aceite de girasol 900 ml', description: 'Aceite de girasol refinado.', price: 1890, bulk_size: 12, retail_price: 2550, stock: 80, category_id: 'cat-almacen', categories: cat('cat-almacen'), image_url: productImage('Aceite', 48) },
  { id: 'p-fideos', name: 'Fideos tirabuzón 500 g', description: 'Fideos secos de trigo candeal.', price: 980, bulk_size: 20, retail_price: 1390, stock: 200, category_id: 'cat-almacen', categories: cat('cat-almacen'), image_url: productImage('Fideos', 35) },
  { id: 'p-arroz', name: 'Arroz largo fino 1 kg', description: 'Arroz largo fino, grano entero.', price: 1290, bulk_size: 10, retail_price: 1790, stock: 0, category_id: 'cat-almacen', categories: cat('cat-almacen'), image_url: productImage('Arroz', 60) },
  { id: 'p-lavandina', name: 'Lavandina concentrada 2 L', description: 'Lavandina con rinde extra.', price: 1150, bulk_size: 8, retail_price: 1690, stock: 64, category_id: 'cat-limpieza', categories: cat('cat-limpieza'), image_url: productImage('Lavandina', 200) },
  { id: 'p-detergente', name: 'Detergente limón 750 ml', description: 'Detergente para vajilla, aroma limón.', price: 1320, bulk_size: 12, retail_price: 1890, stock: 90, category_id: 'cat-limpieza', categories: cat('cat-limpieza'), image_url: productImage('Detergente', 120) },
  { id: 'p-shampoo', name: 'Shampoo nutritivo 400 ml', description: 'Shampoo con aceite de argán.', price: 2400, bulk_size: 6, retail_price: 3650, stock: 36, category_id: 'cat-perfumeria', categories: cat('cat-perfumeria'), image_url: productImage('Shampoo', 280) },
  { id: 'p-jabon', name: 'Jabón de tocador x 3', description: 'Pack de tres jabones de tocador.', price: 1480, bulk_size: 12, retail_price: 2190, stock: 55, category_id: 'cat-perfumeria', categories: cat('cat-perfumeria') },
  { id: 'p-gaseosa', name: 'Gaseosa cola 2,25 L', description: 'Gaseosa sabor cola.', price: 2250, bulk_size: 6, retail_price: 3100, stock: 150, category_id: 'cat-bebidas', categories: cat('cat-bebidas'), image_url: productImage('Cola', 15) },
  { id: 'p-agua', name: 'Agua mineral sin gas 2 L', description: 'Agua mineral natural.', price: 890, bulk_size: 6, retail_price: 1290, stock: 300, category_id: 'cat-bebidas', categories: cat('cat-bebidas'), image_url: productImage('Agua', 210) },
];

const product = (id: string) => PRODUCTS.find((p) => p.id === id)!;
const node = (id: string) => NODES.find((n) => n.id === id)!;

const group = (
  id: string,
  productId: string,
  nodeId: string,
  status: BuyGroup['status'],
  unitsBought: number,
  extra: Partial<BuyGroup> = {},
): BuyGroup => {
  const p = product(productId);
  const targetSize = p.bulk_size;
  const safeBought = Math.min(unitsBought, targetSize);
  return {
    id,
    productId,
    nodeId,
    status,
    targetSize,
    createdAt: iso(-2 * DAY),
    expires_at: endOfToday(),
    product: p,
    node: node(nodeId),
    unitsBought: safeBought,
    unitsLeft: targetSize - safeBought,
    totalWholesaleAmount: targetSize * p.price,
    progress: Math.round((safeBought / targetSize) * 100),
    orders: [
      { id: `${id}-o1`, quantity: Math.max(1, Math.floor(safeBought / 2)), unitPrice: p.price, status: status === 'CANCELLED' ? 'CANCELLED' : 'PAYMENT_HELD', buyerName: 'Lucía Romero', buyerEmail: 'lucia.romero@example.com' },
      { id: `${id}-o2`, quantity: Math.max(1, Math.ceil(safeBought / 2)), unitPrice: p.price, status: status === 'CANCELLED' ? 'CANCELLED' : 'PAYMENT_HELD', buyerName: 'Diego Páez', buyerEmail: 'diego.paez@example.com' },
    ],
    ...extra,
  };
};

export const BUY_GROUPS: BuyGroup[] = [
  group('g-yerba', 'p-yerba', 'node-centro', 'OPEN', 6),
  group('g-aceite', 'p-aceite', 'node-centro', 'OPEN', 11),
  group('g-shampoo', 'p-shampoo', 'node-centro', 'OPEN', 2),
  group('g-gaseosa', 'p-gaseosa', 'node-centro', 'COMPLETED', 6, { closedAt: iso(-3_600_000) }),
  group('g-fideos', 'p-fideos', 'node-centro', 'PROCESSING_ORDER', 20, { closedAt: iso(-1 * DAY) }),
  group('g-detergente', 'p-detergente', 'node-centro', 'SHIPPED', 12, { closedAt: iso(-2 * DAY) }),
  group('g-agua', 'p-agua', 'node-centro', 'READY_FOR_PICKUP', 6, { closedAt: iso(-3 * DAY) }),
  group('g-lavandina', 'p-lavandina', 'node-centro', 'FINALIZED', 8, { closedAt: iso(-6 * DAY) }),
  group('g-jabon', 'p-jabon', 'node-centro', 'CANCELLED', 3, { closedAt: iso(-4 * DAY) }),
  group('g-yerba-nc', 'p-yerba', 'node-nueva-cba', 'OPEN', 4),
  group('g-aceite-ac', 'p-aceite', 'node-alta-cba', 'READY_FOR_PICKUP', 12, { closedAt: iso(-2 * DAY) }),
];

export const CARDS: UserCard[] = [
  { id: 'card-1', profile_id: 'mock-cliente', card_id: 'mp-card-1', last_four: '0604', brand: 'master', expiration_mo: 11, expiration_yr: 2030, created_at: iso(-20 * DAY) },
  { id: 'card-2', profile_id: 'mock-cliente', card_id: 'mp-card-2', last_four: '3704', brand: 'visa', expiration_mo: 7, expiration_yr: 2029, created_at: iso(-5 * DAY) },
];

const order = (id: string, groupId: string, status: GroupOrder['status'], quantity: number, createdOffsetDays: number): GroupOrder => {
  const g = BUY_GROUPS.find((x) => x.id === groupId)!;
  return {
    id,
    group_id: groupId,
    profile_id: 'mock-cliente',
    quantity,
    unit_price: g.product!.price,
    status,
    payment_intent_id: `ORDTST01${id.toUpperCase()}`,
    created_at: iso(createdOffsetDays * DAY),
    group: { id: g.id, status: g.status, target_size: g.targetSize, product: g.product, node: g.node },
  };
};

export const MY_ORDERS: GroupOrder[] = [
  order('ord-1', 'g-yerba', 'PAYMENT_HELD', 2, -1),
  order('ord-2', 'g-aceite', 'PAYMENT_HELD', 1, -1),
  order('ord-3', 'g-fideos', 'CONFIRMED', 3, -2),
  order('ord-4', 'g-detergente', 'CONFIRMED', 2, -3),
  order('ord-5', 'g-agua', 'CONFIRMED', 2, -4),
  order('ord-6', 'g-lavandina', 'FINALIZED', 1, -8),
  order('ord-7', 'g-jabon', 'CANCELLED', 1, -5),
];

export const READY_NEIGHBORS = [
  {
    profileId: 'mock-cliente',
    fullName: 'Valentina Gómez',
    orders: [{ id: 'ord-5', productName: 'Agua mineral sin gas 2 L', quantity: 2, status: 'CONFIRMED' }],
  },
  {
    profileId: 'mock-vecino-2',
    fullName: 'Martín Acosta',
    orders: [
      { id: 'ord-8', productName: 'Agua mineral sin gas 2 L', quantity: 1, status: 'CONFIRMED' },
      { id: 'ord-9', productName: 'Gaseosa cola 2,25 L', quantity: 1, status: 'CONFIRMED' },
    ],
  },
];

export const PROFILES: Record<MockRole, Profile> = {
  ADMIN: { id: 'mock-admin', email: 'admin@redeco.test', first_name: 'Carolina', last_name: 'Bustos', role: 'ADMIN', created_at: iso(-200 * DAY) },
  NODO: { id: 'mock-nodo', email: 'nodo@redeco.test', first_name: 'Marcela', last_name: 'Fernández', role: 'NODO', default_node_id: 'node-centro', created_at: iso(-120 * DAY) },
  CLIENTE: { id: 'mock-cliente', email: 'cliente@redeco.test', first_name: 'Valentina', last_name: 'Gómez', role: 'CLIENTE', default_node_id: 'node-centro', created_at: iso(-45 * DAY) },
};

const MONTHS = ['Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const SAVINGS_STATS = {
  totalSavings: 18450,
  charts: {
    savings: { labels: MONTHS, data: [1200, 3100, 5400, 9800, 14200, 18450] },
    categories: { labels: ['Almacén', 'Limpieza', 'Perfumería', 'Bebidas'], data: [7200, 4100, 3950, 3200] },
    ordersStatus: { labels: ['Pendientes', 'Confirmadas', 'Entregadas', 'Canceladas'], data: [2, 3, 9, 1] },
  },
};

export const ADMIN_STATS = {
  totalProductos: PRODUCTS.length,
  activeProductos: PRODUCTS.filter((p) => (p.stock ?? 0) > 0).length,
  totalNodos: NODES.length,
  comisionesAcumuladas: 86400,
  totalSales: 1240000,
  totalSavings: 412000,
  charts: {
    earnings: { labels: MONTHS, commissionData: [8200, 12400, 15800, 21900, 26300, 31700], salesData: [98000, 146000, 188000, 254000, 318000, 402000] },
    nodeRanking: { labels: NODES.map((n) => n.name), data: [540000, 380000, 210000] },
    consolidationSuccess: { labels: ['Abiertos', 'Consolidados', 'Cancelados'], data: [11, 42, 5] },
  },
};

export const NODE_STATS = {
  node: { name: NODES[0].name, address: NODES[0].address, manager_name: NODES[0].manager_name },
  stats: { processingOrderCount: 3, shippedCount: 2, readyForPickupCount: 5, totalSales: 386500, totalEarnings: 19325 },
  charts: {
    earnings: { labels: MONTHS, commissionData: [2100, 3300, 4700, 6200, 8100, 9900], salesData: [42000, 66000, 94000, 124000, 162000, 198000] },
    logistics: { labels: ['En preparación', 'En camino', 'Para retirar', 'Entregados'], data: [3, 2, 5, 14] },
    topProducts: { labels: ['Yerba mate suave', 'Aceite de girasol', 'Fideos tirabuzón', 'Agua mineral', 'Gaseosa cola'], data: [38, 31, 27, 22, 19] },
  },
};
