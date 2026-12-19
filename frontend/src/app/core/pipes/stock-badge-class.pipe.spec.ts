import { StockBadgeClassPipe } from './stock-badge-class.pipe';

describe('StockBadgeClassPipe', () => {
  const pipe = new StockBadgeClassPipe();

  it('should return red classes for zero, null, or undefined stock', () => {
    expect(pipe.transform(0)).toBe('bg-red-100 text-red-800');
    expect(pipe.transform(null)).toBe('bg-red-100 text-red-800');
    expect(pipe.transform(undefined)).toBe('bg-red-100 text-red-800');
  });

  it('should return amber classes for low stock (1 to 4)', () => {
    expect(pipe.transform(1)).toBe('bg-amber-100 text-amber-800');
    expect(pipe.transform(4)).toBe('bg-amber-100 text-amber-800');
  });

  it('should return emerald classes for stock of 5 or more', () => {
    expect(pipe.transform(5)).toBe('bg-emerald-100 text-emerald-800');
    expect(pipe.transform(25)).toBe('bg-emerald-100 text-emerald-800');
  });
});
