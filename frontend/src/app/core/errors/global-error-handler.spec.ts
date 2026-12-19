import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular/standalone';
import { GlobalErrorHandler } from './global-error-handler';

describe('GlobalErrorHandler', () => {
  let handler: GlobalErrorHandler;
  let toastControllerSpy: jasmine.SpyObj<ToastController>;
  let presentSpy: jasmine.Spy;

  beforeEach(() => {
    presentSpy = jasmine.createSpy('present').and.resolveTo();
    toastControllerSpy = jasmine.createSpyObj<ToastController>('ToastController', ['create']);
    toastControllerSpy.create.and.resolveTo({ present: presentSpy } as any);
    spyOn(console, 'error');

    TestBed.configureTestingModule({
      providers: [GlobalErrorHandler, { provide: ToastController, useValue: toastControllerSpy }],
    });

    handler = TestBed.inject(GlobalErrorHandler);
  });

  it('should log error and display error message in toast', async () => {
    const err = new Error('Boom');
    await handler.handleError(err);

    expect(console.error).toHaveBeenCalledWith('Error no capturado:', err);
    expect(toastControllerSpy.create).toHaveBeenCalledWith({
      message: 'Boom',
      duration: 3000,
      position: 'bottom',
      color: 'danger',
    });
    expect(presentSpy).toHaveBeenCalledTimes(1);
  });

  it('should fall back to default Spanish error message when error has no message', async () => {
    await handler.handleError({});

    expect(toastControllerSpy.create).toHaveBeenCalledWith({
      message: 'Ha ocurrido un error inesperado. Por favor, intente nuevamente.',
      duration: 3000,
      position: 'bottom',
      color: 'danger',
    });
  });
});
