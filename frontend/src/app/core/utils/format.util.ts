const arsCurrencyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatArsCurrency(value: number | string | null | undefined): string {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) {
    return arsCurrencyFormatter.format(0);
  }
  return arsCurrencyFormatter.format(numeric);
}

export function formatProductName(name: string | null | undefined): string {
  if (!name) return '';
  const trimmed = name.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrador',
  NODO: 'Coordinador de Nodo',
  CLIENTE: 'Cliente',
};

export function formatRoleLabel(role: string | null | undefined): string {
  if (!role) return 'Usuario';
  const normalized = role.trim().toUpperCase();
  return ROLE_LABELS[normalized] ?? 'Usuario';
}
