import { environment } from '../../../environments/environment';

export type SecureFieldType = 'cardNumber' | 'expirationDate' | 'securityCode';

export interface SecureField {
  mount(containerId: string): SecureField;
  unmount(): void;
}

export interface MercadoPagoInstance {
  fields: {
    create(
      type: SecureFieldType,
      options?: { placeholder?: string; style?: Record<string, string> },
    ): SecureField;
    createCardToken(data: {
      cardId?: string;
      cardholderName?: string;
      identificationType?: string;
      identificationNumber?: string;
    }): Promise<{ id: string } | undefined>;
  };
}

/** Crea una instancia de MercadoPago.js V2, cargado desde index.html. */
export function createMercadoPagoInstance(): MercadoPagoInstance | undefined {
  const MercadoPago = (window as any).MercadoPago;
  if (!MercadoPago) return undefined;

  try {
    return new MercadoPago(environment.mercadoPagoPublicKey, { locale: 'es-AR' });
  } catch (err) {
    console.error('Error al inicializar SDK de Mercado Pago:', err);
    return undefined;
  }
}

const FIELD_ERRORS: Array<[pattern: RegExp, message: string]> = [
  [/cardNumber/i, 'Revisá el número de tarjeta.'],
  [/expiration/i, 'Revisá la fecha de vencimiento (MM/AA).'],
  [/securityCode/i, 'Revisá el código de seguridad (CVV).'],
];

/** Traduce el rechazo de `createCardToken` (lista de errores por campo) a un mensaje para el usuario. */
export function getCardTokenErrorMessage(error: unknown, fallback: string): string {
  const errors = Array.isArray(error) ? error : [error];
  const fields = errors.map((item) => String(item?.field ?? ''));
  return (
    FIELD_ERRORS.find(([pattern]) => fields.some((field) => pattern.test(field)))?.[1] ?? fallback
  );
}

/** Device ID que publica el script de seguridad de Mercado Pago. */
export function getMercadoPagoDeviceId(): string | undefined {
  return (window as any).MP_DEVICE_SESSION_ID || undefined;
}
