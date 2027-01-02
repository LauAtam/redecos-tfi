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
    expect(classPipe.transform('COMPLETED')).toContain('text-brand');
    expect(classPipe.transform('CANCELLED')).toContain('text-danger-deep');
    expect(classPipe.transform(undefined)).toContain('bg-surface-muted');
    expect(classPipe.transform('OTHER')).toContain('bg-surface-muted');
  });

  it('usa solo cuatro tonos semanticos mas el neutro, sin familias de color ajenas a la marca', () => {
    const classPipe = new BuyGroupStatusClassPipe();
    const all = ['OPEN', 'COMPLETED', 'PROCESSING_ORDER', 'SHIPPED', 'READY_FOR_PICKUP', 'FINALIZED', 'CANCELLED'].map((s) => classPipe.transform(s)).join(' ');
    expect(all).not.toMatch(/sky|orange|violet|rose|emerald/);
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
    expect(classPipe.transform('CONFIRMED')).toContain('text-brand');
    expect(classPipe.transform('PENDING')).toContain('text-navy');
    expect(classPipe.transform('CANCELLED')).toContain('danger');
    expect(classPipe.transform('FINALIZED')).toContain('bg-surface-muted');
    expect(classPipe.transform(null)).toContain('bg-surface-muted');
    expect(classPipe.transform('CUSTOM')).toContain('bg-surface-muted');
  });
});
