import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { StatsService } from './stats.service';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('StatsService', () => {
  let service: StatsService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    const authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getSessionToken']);
    authServiceSpy.getSessionToken.and.resolveTo('jwt-tok');
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () => jsonResponse({}));

    TestBed.configureTestingModule({
      providers: [StatsService, { provide: AuthService, useValue: authServiceSpy }],
    });

    service = TestBed.inject(StatsService);
  });

  it('should fetch node, admin, and client savings stats', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ readyOrders: 3 }));
    const nodeRes = await service.getNodeDashboardStats('node/1');
    expect(nodeRes.data).toEqual({ readyOrders: 3 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/nodes\/node%2F1\/dashboard-stats$/);

    fetchSpy.and.resolveTo(jsonResponse({ users: 25 }));
    const adminRes = await service.getAdminDashboardStats();
    expect(adminRes.data).toEqual({ users: 25 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/admin\/dashboard-stats$/);

    fetchSpy.and.resolveTo(jsonResponse({ totalSavings: 4200 }));
    const savingsRes = await service.getClientSavingsStats();
    expect(savingsRes.data).toEqual({ totalSavings: 4200 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/profiles\/me\/savings-stats$/);
  });
});
