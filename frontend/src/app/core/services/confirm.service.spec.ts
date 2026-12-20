import { TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular/standalone';
import { ConfirmService } from './confirm.service';

describe('ConfirmService', () => {
  let service: ConfirmService;
  let alertCtrl: jasmine.SpyObj<AlertController>;
  let alertEl: jasmine.SpyObj<HTMLIonAlertElement>;

  beforeEach(() => {
    alertEl = jasmine.createSpyObj<HTMLIonAlertElement>('HTMLIonAlertElement', [
      'present',
      'onDidDismiss',
    ]);
    alertEl.present.and.resolveTo();
    alertCtrl = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    alertCtrl.create.and.resolveTo(alertEl);

    TestBed.configureTestingModule({
      providers: [{ provide: AlertController, useValue: alertCtrl }],
    });
    service = TestBed.inject(ConfirmService);
  });

  it('should resolve true when user clicks confirm button', async () => {
    alertEl.onDidDismiss.and.resolveTo({ role: 'destructive' });

    const result = await service.confirm({
      header: 'Cancelar grupo',
      message: '¿Seguro?',
      confirmText: 'Sí, cancelar',
      cancelText: 'Volver',
      destructive: true,
    });

    expect(result).toBeTrue();
    const args = alertCtrl.create.calls.mostRecent().args[0] as any;
    expect(args.header).toBe('Cancelar grupo');
    expect(args.buttons[0]).toEqual({ text: 'Volver', role: 'cancel' });
    expect(args.buttons[1].text).toBe('Sí, cancelar');
    expect(args.buttons[1].role).toBe('destructive');
    expect(args.buttons[1].cssClass).toBe('alert-button-confirm-danger');
    args.buttons[1].handler();
  });

  it('should resolve false on cancel or backdrop dismissal and apply defaults', async () => {
    alertEl.onDidDismiss.and.resolveTo({ role: 'cancel' });
    expect(await service.confirm({ header: 'Aviso', message: 'Mensaje' })).toBeFalse();

    const args = alertCtrl.create.calls.mostRecent().args[0] as any;
    expect(args.buttons[0].text).toBe('Cancelar');
    expect(args.buttons[1].text).toBe('Confirmar');
    expect(args.buttons[1].role).toBe('confirm');
    expect(args.buttons[1].cssClass).toBe('');

    alertEl.onDidDismiss.and.resolveTo({ role: 'backdrop' });
    expect(await service.confirm({ header: 'Aviso', message: 'Mensaje' })).toBeFalse();
  });
});
