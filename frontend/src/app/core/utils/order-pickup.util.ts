import { GroupOrder } from '../models/auth.models';

/** An order can be withdrawn once it is paid (CONFIRMED) and its bulto reached the node. */
export function isReadyForPickup(order: GroupOrder): boolean {
  return order.status === 'CONFIRMED' && order.group?.status === 'READY_FOR_PICKUP';
}

export function countReadyForPickup(orders: GroupOrder[]): number {
  return orders.filter(isReadyForPickup).length;
}
