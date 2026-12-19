import { TestBed } from '@angular/core/testing';
import { Nodo } from '../models/auth.models';
import { AuthService } from './auth.service';
import { NodeService } from './node.service';

const getMockNodo = (overrides: Partial<Nodo> = {}): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Juan Pérez',
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('NodeService', () => {
  let service: NodeService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    const authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getSessionToken']);
    authServiceSpy.getSessionToken.and.resolveTo('jwt-tok');
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () => jsonResponse([]));

    TestBed.configureTestingModule({
      providers: [NodeService, { provide: AuthService, useValue: authServiceSpy }],
    });

    service = TestBed.inject(NodeService);
  });

  it('should perform CRUD requests for nodes', async () => {
    const nodo = getMockNodo();
    fetchSpy.and.resolveTo(jsonResponse([nodo]));
    expect((await service.getNodos()).data).toEqual([nodo]);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes$/);

    fetchSpy.and.resolveTo(jsonResponse(nodo));
    expect((await service.createNodo(nodo)).data).toEqual(nodo);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('POST');

    fetchSpy.and.resolveTo(jsonResponse({ ...nodo, name: 'Nuevo' }));
    expect((await service.updateNodo('node-1', { name: 'Nuevo' })).data?.name).toBe('Nuevo');
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/node-1$/);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('PATCH');

    fetchSpy.and.resolveTo(new Response(null, { status: 204 }));
    expect(await service.deleteNodo('node-1')).toEqual({ success: true, error: null });

    fetchSpy.and.resolveTo(jsonResponse({ message: 'Forbidden' }, 403));
    expect((await service.deleteNodo('node-1')).success).toBeFalse();
  });

  it('should handle OTP generation, pending orders, ready orders, and delivery confirmation', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ otp: '654321' }));
    expect((await service.generateWithdrawalOtp()).data).toEqual({ otp: '654321' });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/generate-withdrawal-otp$/);

    fetchSpy.and.resolveTo(jsonResponse([{ id: 'ord-1' }]));
    await service.getClientPendingOrders('prof/1');
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/client-orders\/prof%2F1$/);

    await service.getClientPendingOrders('prof-1', 'node 1');
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(
      /\/nodes\/client-orders\/prof-1\?nodeId=node%201$/,
    );

    await service.getReadyOrders();
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/ready-orders$/);

    await service.getReadyOrders('node-1');
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/ready-orders\?nodeId=node-1$/);

    fetchSpy.and.resolveTo(jsonResponse({ deliveredCount: 1 }));
    const confirmRes = await service.confirmDelivery({
      profileId: 'prof-1',
      otp: '123456',
      orderIds: ['ord-1'],
    });
    expect(confirmRes.data).toEqual({ deliveredCount: 1 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/confirm-delivery$/);
  });
});
