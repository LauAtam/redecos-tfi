import { GroupOrder } from '../models/auth.models';
import { countReadyForPickup, isReadyForPickup } from './order-pickup.util';

const order = (status: GroupOrder['status'], groupStatus?: string): GroupOrder => ({
  id: `o-${status}-${groupStatus}`,
  group_id: 'g-1',
  profile_id: 'p-1',
  quantity: 1,
  unit_price: 100,
  status,
  created_at: '2026-01-01T00:00:00.000Z',
  group: groupStatus ? { id: 'g-1', status: groupStatus, target_size: 10 } : undefined,
});

describe('order pickup rule', () => {
  it('is ready only when the order is confirmed and its bulto is ready for pickup', () => {
    expect(isReadyForPickup(order('CONFIRMED', 'READY_FOR_PICKUP'))).toBeTrue();
  });

  it('is not ready while payment is held, even if the bulto is ready', () => {
    expect(isReadyForPickup(order('PAYMENT_HELD', 'READY_FOR_PICKUP'))).toBeFalse();
  });

  it('is not ready when the bulto is in another stage or missing', () => {
    expect(isReadyForPickup(order('CONFIRMED', 'IN_TRANSIT'))).toBeFalse();
    expect(isReadyForPickup(order('CONFIRMED'))).toBeFalse();
    expect(isReadyForPickup(order('FINALIZED', 'FINALIZED'))).toBeFalse();
  });

  it('counts the orders that are ready', () => {
    const orders = [
      order('CONFIRMED', 'READY_FOR_PICKUP'),
      order('CONFIRMED', 'READY_FOR_PICKUP'),
      order('PAYMENT_HELD', 'OPEN'),
    ];
    expect(countReadyForPickup(orders)).toBe(2);
    expect(countReadyForPickup([])).toBe(0);
  });
});
