import { BadRequestException } from '@nestjs/common';

export interface MercadoPagoRawError {
  message?: string;
  error?: string;
  status?: number;
  status_detail?: string;
  cause?: Array<{
    code: string | number;
    description: string;
  }>;
  errors?: Array<{
    code?: string;
    message?: string;
    details?: string[];
  }>;
  data?: {
    status?: string;
    status_detail?: string;
    transactions?: {
      payments?: Array<{
        status?: string;
        status_detail?: string;
      }>;
    };
  };
  transactions?: {
    payments?: Array<{
      status?: string;
      status_detail?: string;
    }>;
  };
}

export class MercadoPagoErrorMapper {
  // 1. Diccionario para los códigos de causa (cause.code) de Mercado Pago (Customers & Cards)
  private static readonly causeCodeMap: Record<string, string> = {
    // Errores de Guardado de Tarjeta y Tokenización
    '128': 'La tarjeta ingresada no es válida o fue rechazada por Mercado Pago.',
    '130': 'El método de pago seleccionado no es válido.',
    '324': 'El número de documento ingresado es inválido.',
    '325': 'El mes de vencimiento de la tarjeta es inválido.',
    '326': 'El año de vencimiento de la tarjeta es inválido.',
    '3032': 'El código de seguridad (CVV) es inválido o tiene un formato incorrecto.',

    // Errores de Creación de Pagos
    '2006': 'El token de la tarjeta expiró o es inválido. Por favor, volvé a ingresar los datos.',
    '3002': 'No pudimos validar tu usuario como pagador. Por favor, reintentá.',
    '4006': 'El código de seguridad (CVV) es inválido o tiene un formato incorrecto.',
    '4390': 'El email del comprador no está autorizado (los cobros entre cuentas vinculadas de desarrollador están prohibidos).',
  };

  // 2. Diccionario de códigos de error de alto nivel de Orders API
  private static readonly orderErrorCodeMap: Record<string, string> = {
    invalid_token: 'El token de la tarjeta expiró o es inválido. Por favor, volvé a ingresar los datos.',
    invalid_access_token: 'Error de autenticación con Mercado Pago. Verificá las credenciales del entorno.',
    invalid_parameter: 'Los datos enviados para procesar el pago no son válidos.',
  };

  // 3. Diccionario para los detalles de rechazo (Orders API y Payments API legacy)
  private static readonly rejectDetailMap: Record<string, string> = {
    // Orders API status_detail
    bad_filled_card_data: 'Los datos de la tarjeta son incorrectos. Verificá número, vencimiento y CVV.',
    invalid_card_token: 'El token de la tarjeta expiró o es inválido. Por favor, volvé a ingresar los datos.',
    high_risk: 'El pago fue rechazado por medidas de prevención de fraude.',
    rejected_by_issuer: 'El pago fue rechazado por el banco emisor de la tarjeta.',
    required_call_for_authorize: 'El banco emisor requiere que autorices la operación antes de continuar.',
    max_attempts_exceeded: 'Superaste el límite de intentos permitidos con esta tarjeta. Reintentá más tarde.',
    card_disabled: 'La tarjeta está inhabilitada. Por favor, comunícate con tu banco.',
    insufficient_amount: 'La tarjeta no tiene fondos suficientes para completar la compra.',
    card_insufficient_amount: 'La tarjeta no tiene fondos suficientes para completar la compra.',
    amount_limit_exceeded: 'El monto supera el límite permitido por la tarjeta o por el sistema.',
    processing_error: 'Ocurrió un error técnico al procesar la tarjeta. Por favor, reintentá.',
    invalid_installments: 'La cantidad de cuotas seleccionada no es válida para esta tarjeta.',
    duplicate_payment: 'El pago ya fue registrado anteriormente. Verificá tus consumos.',
    '3ds_challenge_expired': 'Expiró la validación de seguridad 3DS. Por favor, intentá nuevamente.',

    // Payments API legacy status_detail
    cc_rejected_bad_filled_card_number: 'El número de tarjeta ingresado es incorrecto.',
    cc_rejected_bad_filled_date: 'La fecha de vencimiento es incorrecta.',
    cc_rejected_bad_filled_other: 'Los datos de la tarjeta son incorrectos.',
    cc_rejected_bad_filled_security_code: 'El código de seguridad (CVV) ingresado es incorrecto.',
    cc_rejected_blacklist: 'No pudimos procesar el pago con esta tarjeta por motivos de seguridad.',
    cc_rejected_card_disabled: 'La tarjeta está inhabilitada. Por favor, comunícate con tu banco.',
    cc_rejected_card_error: 'Ocurrió un error al procesar la tarjeta. Por favor, reintentá.',
    cc_rejected_duplicated_payment: 'El pago ya fue registrado anteriormente. Verifica tus consumos.',
    cc_rejected_high_risk: 'El pago fue rechazado por medidas de prevención de fraude.',
    cc_rejected_insufficient_amount: 'La tarjeta no tiene fondos suficientes para completar la compra.',
    cc_rejected_invalid_installments: 'La cantidad de cuotas seleccionada no es válida para esta tarjeta.',
    cc_rejected_max_attempts: 'Superaste el límite de intentos permitidos con esta tarjeta. Reintentá mañana.',
    cc_rejected_other_reason: 'El pago fue rechazado por el banco emisor de la tarjeta.',
  };

  /**
   * Mapea un error crudo de la API de Mercado Pago (Orders API y Customers & Cards) a una BadRequestException amigable.
   */
  public static map(rawError: MercadoPagoRawError | Error | any): BadRequestException {
    if (!rawError || typeof rawError !== 'object') {
      return new BadRequestException('Ocurrió un error inesperado al procesar el pago.');
    }

    // 1. Evaluar si viene de Mercado Pago con una "cause" específica (Customers & Cards)
    if (Array.isArray(rawError.cause) && rawError.cause.length > 0) {
      for (const item of rawError.cause) {
        const codeKey = String(item.code);
        if (this.causeCodeMap[codeKey]) {
          return new BadRequestException(this.causeCodeMap[codeKey]);
        }
      }
    }

    // 2. Evaluar status_detail de Orders API (en data/transactions/payments o raíz)
    const statusDetails = [
      rawError.data?.transactions?.payments?.[0]?.status_detail,
      rawError.transactions?.payments?.[0]?.status_detail,
      rawError.data?.status_detail,
      rawError.status_detail,
    ];
    for (const detail of statusDetails) {
      if (detail && this.rejectDetailMap[detail]) {
        return new BadRequestException(this.rejectDetailMap[detail]);
      }
    }

    // 3. Evaluar arreglo errors[] de Orders API (details tipo "pay_xxx: required_call_for_authorize" y code)
    if (Array.isArray(rawError.errors) && rawError.errors.length > 0) {
      for (const err of rawError.errors) {
        if (Array.isArray(err?.details)) {
          for (const detailEntry of err.details) {
            const parts = String(detailEntry).split(':');
            const detailKey = parts[parts.length - 1].trim();
            if (detailKey && this.rejectDetailMap[detailKey]) {
              return new BadRequestException(this.rejectDetailMap[detailKey]);
            }
          }
        }
        const errCode = err?.code ? String(err.code) : '';
        if (errCode && this.orderErrorCodeMap[errCode]) {
          return new BadRequestException(this.orderErrorCodeMap[errCode]);
        }
      }
    }

    // 4. Evaluar mensajes técnicos comunes
    const technicalMessage = rawError.message || rawError.errors?.[0]?.message || '';
    if (technicalMessage.includes('payment method response is empty')) {
      return new BadRequestException(this.causeCodeMap['128']);
    }
    if (technicalMessage.includes('customer not found')) {
      return new BadRequestException('El cliente de Mercado Pago asociado a tu cuenta no fue encontrado.');
    }
    if (technicalMessage.includes('Payer email forbidden')) {
      return new BadRequestException(this.causeCodeMap['4390']);
    }

    // Fallback amigable
    const fallbackMessage =
      rawError.errors?.[0]?.message ||
      rawError.message ||
      'No se pudo procesar la transacción con Mercado Pago.';
    return new BadRequestException(fallbackMessage);
  }
}
