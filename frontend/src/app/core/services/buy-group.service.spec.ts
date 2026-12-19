import { TestBed } from '@angular/core/testing';
import { BuyGroup, GroupOrder } from '../models/auth.models';
import { AuthService } from './auth.service';
import { BuyGroupService } from './buy-group.service';

const getMockBuyGroup = (overrides: Partial<BuyGroup> = {}): BuyGroup => ({
  id: 'grp-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'OPEN',
  targetSize: 10,
  createdAt: '2026-01-01T10:00:00.000Z',
  unitsBought: 4,
  unitsLeft: 6,
  progress: 40,
  ...overrides,
});

const getMockGroupOrder = (overrides: Partial<GroupOrder> = {}): GroupOrder => ({
  id: 'ord-1',
  group_id: 'grp-1',
  profile_id: 'u-1',
  quantity: 2,
  unit_price: 1500,
  status: 'PAYMENT_HELD',
  created_at: '2026-01-01T10:00:00.000Z',
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('BuyGroupService', () => {
  let service: BuyGroupService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    const authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getSessionToken']);
    authServiceSpy.getSessionToken.and.resolveTo('jwt-tok');
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () => jsonResponse([]));

    TestBed.configureTestingModule({
      providers: [BuyGroupService, { provide: AuthService, useValue: authServiceSpy }],
    });

    service = TestBed.inject(BuyGroupService);
  });

  it('should fetch active buy groups with encoded nodeId', async () => {
    const group = getMockBuyGroup();
    fetchSpy.and.resolveTo(jsonResponse([group]));

    const res = await service.getActiveBuyGroups('node 1/a');
    expect(res.data).toEqual([group]);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups\/active\?nodeId=node%201%2Fa$/);
  });

  it('should post joinOrCreateBuyGroup payload', async () => {
    const order = getMockGroupOrder();
    fetchSpy.and.resolveTo(jsonResponse(order));

    const dto = {
      productId: 'prod-1',
      quantity: 2,
      nodeId: 'node-1',
      paymentToken: 'ptok-1',
      paymentMethodId: 'visa',
      paymentTypeId: 'credit_card' as const,
      cardholderEmail: 'vecino@example.com',
    };
    const res = await service.joinOrCreateBuyGroup(dto);

    expect(res.data).toEqual(order);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups\/join$/);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('POST');
  });

  it('should fetch my orders', async () => {
    const order = getMockGroupOrder();
    fetchSpy.and.resolveTo(jsonResponse([order]));

    const res = await service.getMyOrders();
    expect(res.data).toEqual([order]);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups\/my-orders$/);
  });

  it('should list buy groups with and without filters', async () => {
    const group = getMockBuyGroup();
    fetchSpy.and.resolveTo(jsonResponse([group]));

    await service.listBuyGroups();
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups$/);

    await service.listBuyGroups({ status: 'COMPLETED', nodeId: 'node-1', productId: 'prod-1' });
    const url = fetchSpy.calls.mostRecent().args[0] as string;
    expect(url).toContain('status=COMPLETED');
    expect(url).toContain('nodeId=node-1');
    expect(url).toContain('productId=prod-1');
  });

  it('should update buy group status and consolidate groups', async () => {
    const group = getMockBuyGroup({ status: 'SHIPPED' });
    fetchSpy.and.resolveTo(jsonResponse(group));

    const statusRes = await service.updateBuyGroupStatus('grp/1', 'SHIPPED');
    expect(statusRes.data).toEqual(group);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups\/grp%2F1\/status$/);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('PATCH');

    fetchSpy.and.resolveTo(jsonResponse({ consolidated: 2 }));
    const consRes = await service.consolidateBuyGroups({ nodeId: 'node-1', groupIds: ['grp-1'] });
    expect(consRes.data).toEqual({ consolidated: 2 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/buy-groups\/consolidate$/);
  });
});
