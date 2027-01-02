import { AfterViewInit, Component, Input, OnDestroy } from '@angular/core';
import { MercadoPagoInstance, SecureField, SecureFieldType } from '../../utils/mercado-pago-sdk.util';

let nextFieldId = 0;

/**
 * Campo de tarjeta alojado por Mercado Pago (Secure Field de MercadoPago.js V2).
 * El dato se escribe dentro de un iframe de Mercado Pago y nunca llega a la aplicación.
 */
@Component({
  selector: 'app-mp-secure-field',
  standalone: true,
  template: `<div
    [id]="containerId"
    class="w-full px-3 bg-surface border border-ink-faint rounded-xl overflow-hidden"
    [style.height.px]="height"
  ></div>`,
})
export class MpSecureFieldComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) mp: MercadoPagoInstance | undefined;
  @Input({ required: true }) type!: SecureFieldType;
  @Input() placeholder = '';
  @Input() height = 40;

  readonly containerId = `mp-secure-field-${nextFieldId++}`;
  private field?: SecureField;

  ngAfterViewInit() {
    if (!this.mp) return;

    this.field = this.mp.fields.create(this.type, {
      placeholder: this.placeholder,
      style: { fontSize: '12px', height: `${this.height - 2}px` },
    });
    this.field.mount(this.containerId);
  }

  ngOnDestroy() {
    this.field?.unmount();
  }
}
