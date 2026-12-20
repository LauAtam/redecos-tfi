import { formatArsCurrency, formatProductName, formatRoleLabel } from './format.util';

describe('format.util', () => {
  it('formats ARS currency and handles invalid/null values', () => {
    expect(formatArsCurrency(1234.5)).toContain('1.234,50');
    expect(formatArsCurrency('500')).toContain('500,00');
    expect(formatArsCurrency(null)).toContain('0,00');
    expect(formatArsCurrency(undefined)).toContain('0,00');
    expect(formatArsCurrency('abc')).toContain('0,00');
  });

  it('normalizes product names to sentence case', () => {
    expect(formatProductName('  YERBA MATE 1KG  ')).toBe('Yerba mate 1kg');
    expect(formatProductName('')).toBe('');
    expect(formatProductName('   ')).toBe('');
    expect(formatProductName(null)).toBe('');
  });

  it('maps system roles to friendly Spanish labels', () => {
    expect(formatRoleLabel('ADMIN')).toBe('Administrador');
    expect(formatRoleLabel(' nodo ')).toBe('Coordinador de Nodo');
    expect(formatRoleLabel('CLIENTE')).toBe('Cliente');
    expect(formatRoleLabel('UNKNOWN')).toBe('Usuario');
    expect(formatRoleLabel(undefined)).toBe('Usuario');
  });
});
