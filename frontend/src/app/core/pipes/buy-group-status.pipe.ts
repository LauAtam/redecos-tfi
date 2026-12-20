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

const BUY_GROUP_CLASSES: Record<string, string> = {
  OPEN: 'bg-amber-50 text-amber-800 border-amber-200',
  COMPLETED: 'bg-emerald-50 text-[#006b4d] border-emerald-200',
  PROCESSING_ORDER: 'bg-sky-50 text-[#002d4b] border-sky-200',
  SHIPPED: 'bg-orange-50 text-orange-800 border-orange-200',
  READY_FOR_PICKUP: 'bg-violet-50 text-violet-800 border-violet-200',
  FINALIZED: 'bg-slate-100 text-slate-700 border-slate-200',
  CANCELLED: 'bg-rose-50 text-rose-800 border-rose-200',
};

const ORDER_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PAYMENT_HELD: 'Retenido',
  CONFIRMED: 'Cobrado',
  FINALIZED: 'Entregado',
  CANCELLED: 'Cancelado',
};

const ORDER_CLASSES: Record<string, string> = {
  PENDING: 'bg-sky-50 text-[#002d4b] border-sky-200',
  PAYMENT_HELD: 'bg-amber-50 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-emerald-50 text-[#006b4d] border-emerald-200',
  FINALIZED: 'bg-slate-100 text-slate-700 border-slate-200',
  CANCELLED: 'bg-rose-50 text-rose-800 border-rose-200',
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
    if (!status) return 'bg-slate-100 text-slate-700 border-slate-200';
    return BUY_GROUP_CLASSES[status.toUpperCase()] ?? 'bg-slate-100 text-slate-700 border-slate-200';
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
    if (!status) return 'bg-slate-100 text-slate-700 border-slate-200';
    return ORDER_CLASSES[status.toUpperCase()] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
