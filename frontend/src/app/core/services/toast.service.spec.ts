import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular/standalone';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;
  let toastControllerSpy: jasmine.SpyObj<ToastController>;
  let presentSpy: jasmine.Spy;

  beforeEach(() => {
    presentSpy = jasmine.createSpy('present').and.resolveTo();
    toastControllerSpy = jasmine.createSpyObj<ToastController>('ToastController', ['create']);
    toastControllerSpy.create.and.resolveTo({ present: presentSpy } as any);

    TestBed.configureTestingModule({
      providers: [ToastService, { provide: ToastController, useValue: toastControllerSpy }],
    });

    service = TestBed.inject(ToastService);
  });

  it('should present success toast with defaults and custom duration', async () => {
    await service.showSuccess('Guardado');
    expect(toastControllerSpy.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        message: 'Guardado',
        duration: 3000,
        color: 'success',
        icon: 'checkmark-circle-outline',
      }),
    );
    expect(presentSpy).toHaveBeenCalledTimes(1);

    await service.showSuccess('Listo', 1500);
    expect(toastControllerSpy.create).toHaveBeenCalledWith(
      jasmine.objectContaining({ duration: 1500 }),
    );
  });

  it('should present error and warning toasts', async () => {
    await service.showError('Falló');
    expect(toastControllerSpy.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        message: 'Falló',
        duration: 4000,
        color: 'danger',
        icon: 'alert-circle-outline',
      }),
    );

    await service.showWarning('Atención', 2500);
    expect(toastControllerSpy.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        message: 'Atención',
        duration: 2500,
        color: 'warning',
        icon: 'warning-outline',
      }),
    );
    expect(presentSpy).toHaveBeenCalledTimes(2);
  });
});
