export function formatMxn(amount: number, compact = false): string {
  if (compact) {
    const abs = Math.abs(amount);
    const sign = amount < 0 ? '-' : '';
    if (abs >= 1_000_000_000) {
      return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B MXN`;
    }
    if (abs >= 1_000_000) {
      return `${sign}$${(abs / 1_000_000).toFixed(2)}M MXN`;
    }
    if (abs >= 1_000) {
      return `${sign}$${(abs / 1_000).toFixed(1)}k MXN`;
    }
  }
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function terrainLabel(t: string): string {
  switch (t) {
    case 'flat':
      return 'Plano';
    case 'rolling':
      return 'Lomerío';
    case 'mountainous':
      return 'Montañoso';
    default:
      return t;
  }
}

export function surfaceLabel(s: string): string {
  switch (s) {
    case 'asphalt':
      return 'Asfalto';
    case 'concrete':
      return 'Concreto MR-45';
    case 'dirt':
      return 'Terracería';
    default:
      return s;
  }
}

export function costUnitLabel(unit: string): string {
  switch (unit) {
    case 'hour':
      return 'hr';
    case 'day':
      return 'día';
    case 'm3':
      return 'm³';
    case 'ton':
      return 'ton';
    case 'liter':
      return 'L';
    case 'unit':
      return 'pza';
    case 'm':
      return 'm';
    case 'km':
      return 'km';
    default:
      return unit;
  }
}
