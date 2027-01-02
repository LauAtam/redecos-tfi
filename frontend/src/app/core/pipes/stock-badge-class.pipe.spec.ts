import { StockBadgeClassPipe } from './stock-badge-class.pipe';

describe('StockBadgeClassPipe', () => {
  const pipe = new StockBadgeClassPipe();

  it('should return danger classes for zero, null, or undefined stock', () => {
    expect(pipe.transform(0)).toBe('bg-danger-soft text-danger-deep');
    expect(pipe.transform(null)).toBe('bg-danger-soft text-danger-deep');
    expect(pipe.transform(undefined)).toBe('bg-danger-soft text-danger-deep');
  });

  it('should return amber classes for low stock (1 to 4)', () => {
    expect(pipe.transform(1)).toBe('bg-amber-50 text-warning');
    expect(pipe.transform(4)).toBe('bg-amber-50 text-warning');
  });

  it('should return brand classes for stock of 5 or more', () => {
    expect(pipe.transform(5)).toBe('bg-brand-soft text-brand');
    expect(pipe.transform(25)).toBe('bg-brand-soft text-brand');
  });
});
