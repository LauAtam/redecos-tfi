import { TestBed } from '@angular/core/testing';
import { MercadoPagoInstance } from '../../utils/mercado-pago-sdk.util';
import { MpSecureFieldComponent } from './mp-secure-field.component';

describe('MpSecureFieldComponent', () => {
  it('should mount the SDK field and unmount it on destroy', () => {
    const field = {
      mount: jasmine.createSpy('mount'),
      unmount: jasmine.createSpy('unmount'),
    };
    const create = jasmine.createSpy('create').and.returnValue(field);

    const fixture = TestBed.createComponent(MpSecureFieldComponent);
    const component = fixture.componentInstance;
    component.mp = { fields: { create } } as unknown as MercadoPagoInstance;
    component.type = 'securityCode';
    component.placeholder = 'CVV';
    fixture.detectChanges();

    expect(create).toHaveBeenCalledOnceWith(
      'securityCode',
      jasmine.objectContaining({ placeholder: 'CVV' }),
    );
    expect(field.mount).toHaveBeenCalledOnceWith(component.containerId);
    expect(fixture.nativeElement.querySelector(`#${component.containerId}`)).not.toBeNull();

    fixture.destroy();
    expect(field.unmount).toHaveBeenCalledTimes(1);
  });
});
