import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'stockBadgeClass',
  standalone: true,
})
export class StockBadgeClassPipe implements PipeTransform {
  transform(stock: number | undefined | null): string {
    const val = stock || 0;
    if (val === 0) {
      return 'bg-danger-soft text-danger-deep';
    }
    if (val < 5) {
      return 'bg-amber-50 text-warning';
    }
    return 'bg-brand-soft text-brand';
  }
}
