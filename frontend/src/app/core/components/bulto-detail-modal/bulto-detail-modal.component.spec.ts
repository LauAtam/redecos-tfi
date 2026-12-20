import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BuyGroup } from '../../models/auth.models';
import { BultoDetailModalComponent } from './bulto-detail-modal.component';

const getMockGroup = (overrides: Partial<BuyGroup> = {}): BuyGroup => ({
  id: 'grp-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'OPEN',
  targetSize: 12,
  createdAt: '2026-12-20T10:00:00Z',
  unitsBought: 2,
  unitsLeft: 10,
  progress: 16.6,
  product: { id: 'prod-1', name: 'ACEITE GIRASOL', price: 1500, bulk_size: 24 },
  node: { id: 'node-1', name: 'Nodo Centro', address: 'Av. 1', manager_name: 'Ana' },
  orders: [
    {
      id: 'ord-1',
      quantity: 2,
      unitPrice: 1450,
      status: 'PAYMENT_HELD',
      buyerName: 'Vecino Uno',
      buyerEmail: 'vecino@example.com',
    },
  ],
  ...overrides,
});

describe('BultoDetailModalComponent', () => {
  let component: BultoDetailModalComponent;
  let fixture: ComponentFixture<BultoDetailModalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BultoDetailModalComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(BultoDetailModalComponent);
    component = fixture.componentInstance;
  });

  it('should emit closed via didDismiss or fallback dismiss and emit cancelRequested', () => {
    const closedSpy = spyOn(component.closed, 'emit');
    const cancelSpy = spyOn(component.cancelRequested, 'emit');
    const group = getMockGroup();

    fixture.componentRef.setInput('group', group);
    fixture.componentRef.setInput('canCancel', true);
    fixture.detectChanges();

    component.onCancelClick();
    expect(cancelSpy).toHaveBeenCalledWith(group);

    component.onDidDismiss();
    expect(closedSpy).toHaveBeenCalledTimes(1);

    const dismissSpy = jasmine.createSpy('dismiss');
    component.modal = { dismiss: dismissSpy } as any;
    component.dismiss();
    expect(dismissSpy).toHaveBeenCalledTimes(1);

    component.modal = undefined;
    component.dismiss();
    expect(closedSpy).toHaveBeenCalledTimes(2);
  });

  it('should ignore cancel click when group is null', () => {
    const cancelSpy = spyOn(component.cancelRequested, 'emit');
    component.group = null;
    component.onCancelClick();
    expect(cancelSpy).not.toHaveBeenCalled();
  });
});
