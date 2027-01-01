import { Pipe, PipeTransform } from '@angular/core';

const BUY_GROUP_LABELS: Record<string, string> = {
  OPEN: 'En Curso',
  COMPLETED: 'Completado',
  PROCESSING_ORDER: 'Pedido',
  SHIPPED: 'En Camino',
  READY_FOR_PICKUP: 'En Nodo',
  FINALIZED: 'Entregado',
  CANCELLED: 'Cancelado',
};

/**
 * Tonos semánticos de los badges de estado. Respetan la Regla de las Dos Tintas (DESIGN.md):
 * verde = resuelto bien, azul = en curso, ámbar = requiere atención, rojo = cancelado.
 */
const TONE = {
  positive: 'bg-brand-soft text-brand border-brand/20',
  progress: 'bg-navy/5 text-navy border-navy/15',
  attention: 'bg-amber-50 text-warning border-amber-200',
  negative: 'bg-danger-soft text-danger-deep border-danger-line',
  neutral: 'bg-surface-muted text-ink-soft border-line',
} as const;

const BUY_GROUP_CLASSES: Record<string, string> = {
  OPEN: TONE.attention,
  COMPLETED: TONE.positive,
  PROCESSING_ORDER: TONE.progress,
  SHIPPED: TONE.progress,
  READY_FOR_PICKUP: TONE.positive,
  FINALIZED: TONE.neutral,
  CANCELLED: TONE.negative,
};

const ORDER_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PAYMENT_HELD: 'Retenido',
  CONFIRMED: 'Cobrado',
  FINALIZED: 'Entregado',
  CANCELLED: 'Cancelado',
};

const ORDER_CLASSES: Record<string, string> = {
  PENDING: TONE.progress,
  PAYMENT_HELD: TONE.attention,
  CONFIRMED: TONE.positive,
  FINALIZED: TONE.neutral,
  CANCELLED: TONE.negative,
};

@Pipe({ name: 'buyGroupStatusLabel', standalone: true })
export class BuyGroupStatusLabelPipe implements PipeTransform {
  transform(status: string | null | undefined): string {
    if (!status) return 'Desconocido';
    return BUY_GROUP_LABELS[status.toUpperCase()] ?? status;
  }
}

@Pipe({ name: 'buyGroupStatusClass', standalone: true })
export class BuyGroupStatusClassPipe implements PipeTransform {
  transform(status: string | null | undefined): string {
    if (!status) return TONE.neutral;
    return BUY_GROUP_CLASSES[status.toUpperCase()] ?? TONE.neutral;
  }
}

@Pipe({ name: 'orderStatusLabel', standalone: true })
export class OrderStatusLabelPipe implements PipeTransform {
  transform(status: string | null | undefined): string {
    if (!status) return 'Desconocido';
    return ORDER_LABELS[status.toUpperCase()] ?? status;
  }
}

@Pipe({ name: 'orderStatusClass', standalone: true })
export class OrderStatusClassPipe implements PipeTransform {
  transform(status: string | null | undefined): string {
    if (!status) return TONE.neutral;
    return ORDER_CLASSES[status.toUpperCase()] ?? TONE.neutral;
  }
}
