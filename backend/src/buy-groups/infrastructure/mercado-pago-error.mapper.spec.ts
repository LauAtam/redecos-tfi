import { BadRequestException } from '@nestjs/common';
import { MercadoPagoErrorMapper } from './mercado-pago-error.mapper';

describe('MercadoPagoErrorMapper', () => {
  it('should map Orders API errors[].details entries with payment prefix', () => {
    const err = MercadoPagoErrorMapper.map({
      errors: [
        {
          code: 'failed',
          message: 'The following transactions failed',
          details: ['pay_01JE797F7RX989RWQJHP4VHF94: required_call_for_authorize'],
        },
      ],
    });

    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toMatch(/autorices la operación/i);
  });

  it('should map Orders API nested data.transactions.payments[0].status_detail values', () => {
    expect(
      MercadoPagoErrorMapper.map({
        data: {
          status: 'failed',
          transactions: { payments: [{ status: 'failed', status_detail: 'insufficient_amount' }] },
        },
      }).message,
    ).toMatch(/fondos suficientes/i);

    expect(
      MercadoPagoErrorMapper.map({
        data: {
          status: 'failed',
          transactions: { payments: [{ status: 'failed', status_detail: 'bad_filled_card_data' }] },
        },
      }).message,
    ).toMatch(/datos de la tarjeta son incorrectos/i);

    expect(
      MercadoPagoErrorMapper.map({
        data: {
          status: 'failed',
          transactions: { payments: [{ status: 'failed', status_detail: 'high_risk' }] },
        },
      }).message,
    ).toMatch(/prevención de fraude/i);
  });

  it('should preserve legacy Customers & Cards cause[] mappings', () => {
    expect(MercadoPagoErrorMapper.map({ cause: [{ code: 128, description: 'invalid' }] }).message).toMatch(
      /tarjeta ingresada no es válida/i,
    );
    expect(MercadoPagoErrorMapper.map({ cause: [{ code: 3032, description: 'cvv' }] }).message).toMatch(
      /CVV/i,
    );
    expect(MercadoPagoErrorMapper.map({ cause: [{ code: 4390, description: 'payer' }] }).message).toMatch(
      /email del comprador no está autorizado/i,
    );
  });

  it('should handle non-object inputs, order error codes, technical messages, and fallbacks', () => {
    expect(MercadoPagoErrorMapper.map(null).message).toMatch(/error inesperado/i);
    expect(MercadoPagoErrorMapper.map('raw-string').message).toMatch(/error inesperado/i);

    expect(
      MercadoPagoErrorMapper.map({
        errors: [{ code: 'invalid_token', message: 'bad token' }],
      }).message,
    ).toMatch(/token de la tarjeta expiró/i);

    expect(
      MercadoPagoErrorMapper.map({
        message: 'payment method response is empty',
      }).message,
    ).toMatch(/tarjeta ingresada no es válida/i);

    expect(
      MercadoPagoErrorMapper.map({
        message: 'customer not found',
      }).message,
    ).toMatch(/cliente de Mercado Pago/i);

    expect(
      MercadoPagoErrorMapper.map({
        message: 'Payer email forbidden',
      }).message,
    ).toMatch(/email del comprador no está autorizado/i);

    expect(
      MercadoPagoErrorMapper.map({
        message: 'Custom MP failure',
      }).message,
    ).toBe('Custom MP failure');

    expect(MercadoPagoErrorMapper.map({}).message).toMatch(
      /No se pudo procesar la transacción/i,
    );
  });
});
