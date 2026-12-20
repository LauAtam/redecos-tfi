import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BuyGroup } from '../../models/auth.models';
import { BultoAction, BultoCardComponent } from './bulto-card.component';

const getMockBuyGroup = (overrides: Partial<BuyGroup> = {}): BuyGroup => ({
  id: '12345678-abcd-ef01',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'COMPLETED',
  targetSize: 10,
  createdAt: '2026-01-01T00:00:00.000Z',
  unitsBought: 10,
  unitsLeft: 0,
  progress: 100,
  product: { id: 'prod-1', name: 'Aceite Girasol', price: 2200, bulk_size: 10 },
  ...overrides,
});

const getMockAction = (overrides: Partial<BultoAction> = {}): BultoAction => ({
  type: 'mark_shipped',
  label: 'Marcar en camino',
  icon: 'car-outline',
  colorClass: '[--background:#006b4d] [--color:#ffffff]',
  ...overrides,
});

describe('BultoCardComponent', () => {
  let component: BultoCardComponent;
  let fixture: ComponentFixture<BultoCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BultoCardComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(BultoCardComponent);
    component = fixture.componentInstance;
  });

  it('should render OPEN and COMPLETED progress bar and status labels across all states', () => {
    const statuses: Array<{ status: BuyGroup['status']; label: string }> = [
      { status: 'OPEN', label: 'En Curso' },
      { status: 'COMPLETED', label: 'Completado' },
      { status: 'PROCESSING_ORDER', label: 'Pedido' },
      { status: 'SHIPPED', label: 'En Camino' },
      { status: 'READY_FOR_PICKUP', label: 'En Nodo' },
      { status: 'FINALIZED', label: 'Entregado' },
      { status: 'CANCELLED', label: 'Cancelado' },
    ];

    for (const entry of statuses) {
      fixture.componentRef.setInput('group', getMockBuyGroup({ status: entry.status }));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain(entry.label);
    }

    fixture.componentRef.setInput(
      'group',
      getMockBuyGroup({ status: 'OPEN', unitsBought: 1, targetSize: 144 }),
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('1 / 144 Unidades');
    expect(component.progressPercent).toBeCloseTo((1 / 144) * 100, 4);

    fixture.componentRef.setInput(
      'group',
      getMockBuyGroup({ status: 'OPEN', unitsBought: 1, targetSize: 0 }),
    );
    expect(component.progressPercent).toBe(0);

    fixture.componentRef.setInput(
      'group',
      getMockBuyGroup({ status: 'OPEN', unitsBought: 15, targetSize: 10 }),
    );
    expect(component.progressPercent).toBe(100);

    fixture.componentRef.setInput('group', getMockBuyGroup({ status: 'COMPLETED' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('10 / 10 Unidades');
  });

  it('should emit actionClicked on card click and stop propagation on action button click', () => {
    const group = getMockBuyGroup();
    const action = getMockAction();
    const emitSpy = spyOn(component.actionClicked, 'emit');

    fixture.componentRef.setInput('group', group);
    fixture.componentRef.setInput('actions', [action]);
    fixture.detectChanges();

    component.onCardClick();
    expect(emitSpy).toHaveBeenCalledWith({ type: 'view_detail', group });

    const event = jasmine.createSpyObj<Event>('Event', ['stopPropagation']);
    component.onActionClick('mark_shipped', event);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith({ type: 'mark_shipped', group });
  });
});
