import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ForbiddenException } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { MercadoPagoService } from '../src/buy-groups/infrastructure/mercado-pago.service';
import * as jwt from 'jsonwebtoken';

describe('BuyGroups Admin (E2E)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let config: ConfigService;

  let jwtSecret: string;
  let adminToken: string;
  let nodoAToken: string;
  let nodoBToken: string;

  let product: any;
  let nodeA: any;
  let nodeB: any;

  let adminUser: any;
  let nodoAUser: any;
  let nodoBUser: any;
  let originalAdminState: { role: string; default_node_id: string | null } | null = null;
  let originalNodoAState: { role: string; default_node_id: string | null } | null = null;
  let originalNodoBState: { role: string; default_node_id: string | null } | null = null;

  let groupNodeA: any;
  let groupNodeB: any;

  const mockMercadoPagoService = {
    createPreauthorizedPayment: jest.fn(),
    capturePayment: jest.fn(),
    cancelPayment: jest.fn().mockResolvedValue(true),
    refundPayment: jest.fn().mockResolvedValue(true),
    getPaymentStatus: jest.fn().mockResolvedValue(null),
  };

  function generateToken(userId: string, email: string, role: string): string {
    const payload = {
      sub: userId,
      email: email,
      app_metadata: {
        role: role,
      },
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const decodedSecret = Buffer.from(jwtSecret, 'base64');
    return jwt.sign(payload, decodedSecret, {
      algorithm: 'HS256',
      header: {
        alg: 'HS256',
        typ: 'JWT',
        kid: 'mock-test-kid',
      },
    });
  }

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl.includes('supabase.co') && process.env.ALLOW_E2E_ON_REMOTE_DB !== 'true') {
      throw new Error(
        'Abortando E2E: DATABASE_URL apunta a supabase.co. Ejecutá contra PostgreSQL local o configurá ALLOW_E2E_ON_REMOTE_DB=true.',
      );
    }

    // Darle tiempo a las conexiones previas de Jest para cerrarse y evitar la saturación del pool
    await new Promise((resolve) => setTimeout(resolve, 5000));

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MercadoPagoService)
      .useValue(mockMercadoPagoService)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    config = app.get(ConfigService);
    jwtSecret = config.get<string>('SUPABASE_JWT_SECRET') || '';

    // 1. Obtener/Crear Nodos y Productos para pruebas
    product = await prisma.productos.findFirst();
    if (!product) {
      product = await prisma.productos.create({
        data: {
          name: 'Producto Test Admin',
          price: 10.0,
          bulk_size: 2,
          stock: 10,
        },
      });
    }

    const existingNodes = await prisma.nodos.findMany({ take: 2 });
    if (existingNodes.length >= 2) {
      nodeA = existingNodes[0];
      nodeB = existingNodes[1];
    } else {
      nodeA = await prisma.nodos.create({
        data: { name: 'Nodo Test A', address: 'Calle A 123', manager_name: 'Coordinador A' },
      });
      nodeB = await prisma.nodos.create({
        data: { name: 'Nodo Test B', address: 'Calle B 456', manager_name: 'Coordinador B' },
      });
    }

    // 2. Obtener/Crear perfiles para testing
    // Encontrar perfiles reales para evitar crear usuarios de auth huérfanos
    const profiles = await prisma.profiles.findMany({ take: 3 });
    if (profiles.length >= 3) {
      adminUser = profiles[0];
      nodoAUser = profiles[1];
      nodoBUser = profiles[2];
    } else {
      throw new Error('Se requieren al menos 3 perfiles en la DB para ejecutar este E2E.');
    }

    // Guardar estados originales para restauración
    originalAdminState = { role: adminUser.role, default_node_id: adminUser.default_node_id };
    originalNodoAState = { role: nodoAUser.role, default_node_id: nodoAUser.default_node_id };
    originalNodoBState = { role: nodoBUser.role, default_node_id: nodoBUser.default_node_id };

    await prisma.profiles.update({
      where: { id: adminUser.id },
      data: { role: 'ADMIN' },
    });
    await prisma.profiles.update({
      where: { id: nodoAUser.id },
      data: { role: 'NODO', default_node_id: nodeA.id },
    });
    await prisma.profiles.update({
      where: { id: nodoBUser.id },
      data: { role: 'NODO', default_node_id: nodeB.id },
    });

    // Generar tokens
    adminToken = generateToken(adminUser.id, adminUser.email, 'ADMIN');
    nodoAToken = generateToken(nodoAUser.id, nodoAUser.email, 'NODO');
    nodoBToken = generateToken(nodoBUser.id, nodoBUser.email, 'NODO');

    // 3. Crear grupos de compra para pruebas
    groupNodeA = await prisma.buy_groups.create({
      data: {
        product_id: product.id,
        node_id: nodeA.id,
        status: 'SHIPPED',
        target_size: 2,
      },
    });

    groupNodeB = await prisma.buy_groups.create({
      data: {
        product_id: product.id,
        node_id: nodeB.id,
        status: 'SHIPPED',
        target_size: 2,
      },
    });
  });

  afterAll(async () => {
    // Limpieza de grupos creados
    await prisma.group_orders.deleteMany({
      where: { group_id: { in: [groupNodeA.id, groupNodeB.id] } },
    });
    await prisma.buy_groups.deleteMany({
      where: { id: { in: [groupNodeA.id, groupNodeB.id] } },
    });

    if (originalAdminState) {
      await prisma.profiles.update({ where: { id: adminUser.id }, data: originalAdminState });
    }
    if (originalNodoAState) {
      await prisma.profiles.update({ where: { id: nodoAUser.id }, data: originalNodoAState });
    }
    if (originalNodoBState) {
      await prisma.profiles.update({ where: { id: nodoBUser.id }, data: originalNodoBState });
    }

    await app.close();
  });

  describe('GET /buy-groups (Filtrado y seguridad)', () => {
    it('debería permitir al ADMIN listar todos los grupos de todos los nodos', async () => {
      const res = await request(app.getHttpServer())
        .get('/buy-groups')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(2);
    });

    it('debería restringir al Coordinador de Nodo A a ver solo sus grupos', async () => {
      const res = await request(app.getHttpServer())
        .get('/buy-groups')
        .set('Authorization', `Bearer ${nodoAToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      // Validar que ninguno de los grupos devueltos pertenezca a nodeB
      res.body.forEach((group: any) => {
        expect(group.nodeId).toBe(nodeA.id);
        expect(group.nodeId).not.toBe(nodeB.id);
      });
    });
  });

  describe('PATCH /buy-groups/:id/status (Máquina de estados y seguridad)', () => {
    it('debería permitir al Coordinador de Nodo A actualizar su grupo a READY_FOR_PICKUP', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/buy-groups/${groupNodeA.id}/status`)
        .set('Authorization', `Bearer ${nodoAToken}`)
        .send({ status: 'READY_FOR_PICKUP' })
        .expect(200);

      expect(res.body.status).toBe('READY_FOR_PICKUP');
    });

    it('debería prohibir al Coordinador de Nodo A actualizar el grupo del Nodo B', async () => {
      await request(app.getHttpServer())
        .patch(`/buy-groups/${groupNodeB.id}/status`)
        .set('Authorization', `Bearer ${nodoAToken}`)
        .send({ status: 'READY_FOR_PICKUP' })
        .expect(403);
    });

    it('debería prohibir al Coordinador de Nodo A actualizar a un estado no permitido (ej: CANCELLED)', async () => {
      await request(app.getHttpServer())
        .patch(`/buy-groups/${groupNodeA.id}/status`)
        .set('Authorization', `Bearer ${nodoAToken}`)
        .send({ status: 'CANCELLED' })
        .expect(403);
    });

    it('debería permitir al ADMIN cancelar cualquier grupo OPEN/PROCESSING_ORDER y disparar cancelPayment', async () => {
      const cancelableGroup = await prisma.buy_groups.create({
        data: {
          product_id: product.id,
          node_id: nodeA.id,
          status: 'OPEN',
          target_size: 2,
        },
      });

      const testOrder = await prisma.group_orders.create({
        data: {
          group_id: cancelableGroup.id,
          profile_id: adminUser.id,
          quantity: 1,
          unit_price: 10.0,
          status: 'PAYMENT_HELD',
          payment_intent_id: 'test_held_payment_123',
        },
      });

      try {
        const res = await request(app.getHttpServer())
          .patch(`/buy-groups/${cancelableGroup.id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'CANCELLED' })
          .expect(200);

        expect(res.body.status).toBe('CANCELLED');

        // Validar que se llamó a Mercado Pago para cancelar la pre-autorización con idempotencia
        expect(mockMercadoPagoService.cancelPayment).toHaveBeenCalledWith(
          'test_held_payment_123',
          expect.any(String),
        );

        // Validar que la orden en DB cambió a CANCELLED
        const orderInDb = await prisma.group_orders.findUnique({
          where: { id: testOrder.id },
        });
        expect(orderInDb?.status).toBe('CANCELLED');
      } finally {
        await prisma.group_orders.deleteMany({ where: { group_id: cancelableGroup.id } });
        await prisma.buy_groups.delete({ where: { id: cancelableGroup.id } });
      }
    });
  });

  describe('POST /buy-groups/consolidate (Consolidación en lote)', () => {
    let completedGroup: any;

    beforeAll(async () => {
      // Crear un grupo en estado COMPLETED para probar la consolidación
      completedGroup = await prisma.buy_groups.create({
        data: {
          product_id: product.id,
          node_id: nodeA.id,
          status: 'COMPLETED',
          target_size: 2,
        },
      });

      // Crear una orden CONFIRMED en el grupo
      await prisma.group_orders.create({
        data: {
          group_id: completedGroup.id,
          profile_id: adminUser.id,
          quantity: 2,
          unit_price: 10.0,
          status: 'CONFIRMED',
        },
      });
    });

    afterAll(async () => {
      await prisma.group_orders.deleteMany({
        where: { group_id: completedGroup.id },
      });
      await prisma.buy_groups.delete({
        where: { id: completedGroup.id },
      });
    });

    it('debería prohibir a un Coordinador de Nodo consolidar grupos de otro nodo', async () => {
      await request(app.getHttpServer())
        .post('/buy-groups/consolidate')
        .set('Authorization', `Bearer ${nodoBToken}`) // Token del Nodo B intentando consolidar en Nodo A
        .send({
          nodeId: nodeA.id,
          groupIds: [completedGroup.id],
        })
        .expect(403);
    });

    it('debería permitir al Coordinador de su nodo consolidar sus grupos COMPLETED', async () => {
      const res = await request(app.getHttpServer())
        .post('/buy-groups/consolidate')
        .set('Authorization', `Bearer ${nodoAToken}`)
        .send({
          nodeId: nodeA.id,
          groupIds: [completedGroup.id],
        })
        .expect(201);

      expect(res.body.nodeId).toBe(nodeA.id);
      expect(res.body.consolidatedGroupsCount).toBe(1);
      expect(res.body.items.length).toBe(1);
      expect(res.body.items[0].productId).toBe(product.id);
      expect(res.body.items[0].totalQuantity).toBe(2);

      // Verificar que el estado del grupo en base de datos cambió a PROCESSING_ORDER
      const groupInDb = await prisma.buy_groups.findUnique({
        where: { id: completedGroup.id },
      });
      expect(groupInDb?.status).toBe('PROCESSING_ORDER');
    });
  });
});

