import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppFacadeService } from '../../../app-facade.service';
import { GroupOrder } from '../../models/auth.models';
import { PickupBannerComponent } from './pickup-banner.component';

const ready = (id: string): GroupOrder => ({
  id,
  group_id: 'g-1',
  profile_id: 'p-1',
  quantity: 1,
  unit_price: 100,
  status: 'CONFIRMED',
  created_at: '2026-01-01T00:00:00.000Z',
  group: { id: 'g-1', status: 'READY_FOR_PICKUP', target_size: 10 },
});

describe('PickupBannerComponent', () => {
  let fixture: ComponentFixture<PickupBannerComponent>;
  let facade: jasmine.SpyObj<AppFacadeService>;

  const render = async (result: { data: GroupOrder[] | null; error: { code: string; message: string } | null }) => {
    facade.getMyOrders.and.resolveTo(result);
    fixture = TestBed.createComponent(PickupBannerComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(async () => {
    facade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', ['getMyOrders']);
    await TestBed.configureTestingModule({
      imports: [PickupBannerComponent],
      providers: [{ provide: AppFacadeService, useValue: facade }, provideRouter([])],
    }).compileComponents();
  });

  it('announces a single order ready for pickup and links to Mis compras', async () => {
    const host = await render({ data: [ready('a')], error: null });

    const link = host.querySelector('a');
    expect(link?.textContent).toContain('Tenés 1 compra lista para retirar');
    expect(link?.getAttribute('href')).toBe('/cliente/mis-compras');
  });

  it('pluralizes when several orders are ready', async () => {
    const host = await render({ data: [ready('a'), ready('b')], error: null });

    expect(host.querySelector('a')?.textContent).toContain('Tenés 2 compras listas para retirar');
  });

  it('stays hidden when nothing is ready', async () => {
    const host = await render({ data: [], error: null });

    expect(host.querySelector('a')).toBeNull();
  });

  it('stays hidden when the orders request fails', async () => {
    const host = await render({ data: null, error: { code: 'ERR', message: 'boom' } });

    expect(host.querySelector('a')).toBeNull();
  });
});
