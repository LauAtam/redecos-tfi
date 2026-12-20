import {
  BuyGroupStatusClassPipe,
  BuyGroupStatusLabelPipe,
  OrderStatusClassPipe,
  OrderStatusLabelPipe,
} from './buy-group-status.pipe';

describe('buy-group-status pipes', () => {
  it('maps every buy group status to Spanish label and badge class', () => {
    const labelPipe = new BuyGroupStatusLabelPipe();
    const classPipe = new BuyGroupStatusClassPipe();

    expect(labelPipe.transform('OPEN')).toBe('En Curso');
    expect(labelPipe.transform('COMPLETED')).toBe('Completado');
    expect(labelPipe.transform('PROCESSING_ORDER')).toBe('Pedido');
    expect(labelPipe.transform('SHIPPED')).toBe('En Camino');
    expect(labelPipe.transform('READY_FOR_PICKUP')).toBe('En Nodo');
    expect(labelPipe.transform('FINALIZED')).toBe('Entregado');
    expect(labelPipe.transform('CANCELLED')).toBe('Cancelado');
    expect(labelPipe.transform(null)).toBe('Desconocido');
    expect(labelPipe.transform('OTHER')).toBe('OTHER');

    expect(classPipe.transform('OPEN')).toContain('amber');
    expect(classPipe.transform('COMPLETED')).toContain('#006b4d');
    expect(classPipe.transform('CANCELLED')).toContain('rose');
    expect(classPipe.transform(undefined)).toContain('slate');
    expect(classPipe.transform('OTHER')).toContain('slate');
  });

  it('maps every order status to Spanish label and badge class', () => {
    const labelPipe = new OrderStatusLabelPipe();
    const classPipe = new OrderStatusClassPipe();

    expect(labelPipe.transform('PENDING')).toBe('Pendiente');
    expect(labelPipe.transform('PAYMENT_HELD')).toBe('Retenido');
    expect(labelPipe.transform('CONFIRMED')).toBe('Cobrado');
    expect(labelPipe.transform('FINALIZED')).toBe('Entregado');
    expect(labelPipe.transform('CANCELLED')).toBe('Cancelado');
    expect(labelPipe.transform('')).toBe('Desconocido');
    expect(labelPipe.transform('CUSTOM')).toBe('CUSTOM');

    expect(classPipe.transform('PAYMENT_HELD')).toContain('amber');
    expect(classPipe.transform('CONFIRMED')).toContain('#006b4d');
    expect(classPipe.transform('FINALIZED')).toContain('slate');
    expect(classPipe.transform(null)).toContain('slate');
    expect(classPipe.transform('CUSTOM')).toContain('slate');
  });
});
