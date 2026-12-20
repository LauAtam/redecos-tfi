import { ElementRef, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { BehaviorSubject } from 'rxjs';
import { Chart } from 'chart.js/auto';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { Profile, UserCard } from '../../../core/models/auth.models';
import { AccountTabComponent } from './account-tab.component';

const getMockCard = (overrides: Partial<UserCard> = {}): UserCard => ({
  id: 'card-1',
  profile_id: 'u-1',
  card_id: 'mp-1',
  last_four: '4242',
  brand: 'visa',
  expiration_mo: 8,
  expiration_yr: 2032,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const getMockStats = () => ({
  totalSavings: 3500,
  charts: {
    savings: { labels: ['Ene', 'Feb'], data: [1000, 3500] },
    categories: { labels: ['Almacén'], data: [3500] },
    ordersStatus: { labels: ['Entregado'], data: [2] },
  },
});

describe('AccountTabComponent', () => {
  let component: AccountTabComponent;
  let fixture: ComponentFixture<AccountTabComponent>;
  let userRoleSignal = signal<string | null>('CLIENTE');
  let appFacadeSpy: any;
  let toastSpy: jasmine.SpyObj<ToastService>;
  let navCtrlSpy: jasmine.SpyObj<NavController>;

  beforeEach(async () => {
    userRoleSignal = signal<string | null>('CLIENTE');
    appFacadeSpy = {
      userRole: userRoleSignal,
      currentUser$: new BehaviorSubject<Profile | null>(null).asObservable(),
      listSavedCards: jasmine.createSpy('listSavedCards').and.resolveTo({
        data: [getMockCard()],
        error: null,
      }),
      getClientSavingsStats: jasmine.createSpy('getClientSavingsStats').and.resolveTo({
        data: getMockStats(),
        error: null,
      }),
      deleteSavedCard: jasmine.createSpy('deleteSavedCard').and.resolveTo({
        success: true,
        error: null,
      }),
    };
    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);
    navCtrlSpy = jasmine.createSpyObj<NavController>('NavController', [
      'navigateForward',
      'navigateRoot',
    ]);

    await TestBed.configureTestingModule({
      imports: [AccountTabComponent],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: ToastService, useValue: toastSpy },
        { provide: NavController, useValue: navCtrlSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AccountTabComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
    fixture.destroy();
  });

  it('should load saved cards and savings stats on init and handle errors', async () => {
    await Promise.resolve();
    expect(component.savedCards().length).toBe(1);
    expect(component.totalSavings()).toBe(3500);

    spyOn(console, 'error');
    appFacadeSpy.listSavedCards.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Error tarjetas' },
    });
    appFacadeSpy.getClientSavingsStats.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Error stats' },
    });
    await component.loadCards();
    await component.loadSavingsStats();
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('should open and close stats modal and render or skip charts cleanly', fakeAsync(() => {
    spyOn(console, 'warn');
    component.savingsStatsData = null;
    component.renderAllStatsCharts();
    expect(console.warn).toHaveBeenCalled();

    component.savingsStatsData = getMockStats();
    component.savingsCanvas = new ElementRef(document.createElement('canvas'));
    component.categoriesCanvas = new ElementRef(document.createElement('canvas'));
    component.ordersStatusCanvas = new ElementRef(document.createElement('canvas'));

    component.openStatsModal();
    expect(component.isStatsModalOpen).toBeTrue();
    tick(200);

    component.renderAllStatsCharts();
    component.closeStatsModal();
    expect(component.isStatsModalOpen).toBeFalse();
  }));

  it('should manage add-card modal and deleteCard with duplicate guard', async () => {
    component.openAddCardModal();
    expect(component.isAddCardModalOpen).toBeTrue();
    component.onCardSaved(getMockCard());
    expect(component.isAddCardModalOpen).toBeFalse();

    component.deletingCardId.set('card-1');
    await component.deleteCard('card-1');
    expect(appFacadeSpy.deleteSavedCard).not.toHaveBeenCalled();

    component.deletingCardId.set(null);
    await component.deleteCard('card-1');
    expect(toastSpy.showSuccess).toHaveBeenCalledWith('Tarjeta eliminada.');

    appFacadeSpy.deleteSavedCard.and.resolveTo({
      success: false,
      error: { code: 'api/400', message: 'No se pudo borrar' },
    });
    await component.deleteCard('card-1');
    expect(toastSpy.showError).toHaveBeenCalledWith('No se pudo borrar');
    expect(component.deletingCardId()).toBeNull();
  });

  it('should navigate by role and emit logout', () => {
    const logoutSpy = spyOn(component.logout, 'emit');

    component.goToMisCompras();
    expect(navCtrlSpy.navigateForward).toHaveBeenCalledWith('/cliente/mis-compras');

    userRoleSignal.set('ADMIN');
    component.goToConsolidacion();
    expect(navCtrlSpy.navigateForward).toHaveBeenCalledWith('/admin/logistica');

    userRoleSignal.set('NODO');
    component.goToConsolidacion();
    expect(navCtrlSpy.navigateForward).toHaveBeenCalledWith('/nodo/logistica');

    userRoleSignal.set('CLIENTE');
    component.goToConsolidacion();
    expect(navCtrlSpy.navigateForward).toHaveBeenCalledTimes(3);

    component.onLogout();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it('should show Volver al panel de admin only for ADMIN and navigate to /admin/dashboard', () => {
    expect(fixture.nativeElement.textContent).not.toContain('Volver al panel de admin');
    component.goToAdminPanel();
    expect(navCtrlSpy.navigateRoot).not.toHaveBeenCalled();

    userRoleSignal.set('NODO');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Volver al panel de admin');
    component.goToAdminPanel();
    expect(navCtrlSpy.navigateRoot).not.toHaveBeenCalled();

    userRoleSignal.set('ADMIN');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Volver al panel de admin');
    component.goToAdminPanel();
    expect(navCtrlSpy.navigateRoot).toHaveBeenCalledWith('/admin/dashboard');
  });
});
