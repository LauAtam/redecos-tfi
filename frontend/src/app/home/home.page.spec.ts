import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { signal } from '@angular/core';
import { BehaviorSubject, of } from 'rxjs';
import { HomePage } from './home.page';
import { AppFacadeService } from '../app-facade.service';

const getMockProfile = (overrides: Record<string, any> = {}) => ({
  id: 'user-123',
  email: 'vecino@redeco.test',
  first_name: 'Ana',
  last_name: 'Gómez',
  role: 'CLIENTE',
  default_node_id: 'node-1',
  ...overrides,
});

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;
  let mockAppFacadeService: any;
  let mockRouter: any;
  let currentUserSubject: BehaviorSubject<any>;
  let queryParamsSubject: BehaviorSubject<Record<string, any>>;

  beforeEach(async () => {
    currentUserSubject = new BehaviorSubject<any>(getMockProfile());
    queryParamsSubject = new BehaviorSubject<Record<string, any>>({});

    mockRouter = {
      navigate: jasmine.createSpy('navigate'),
      events: of(),
      createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
      serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/'),
    };

    mockAppFacadeService = {
      currentUser$: currentUserSubject.asObservable(),
      getMyOrders: jasmine.createSpy('getMyOrders').and.resolveTo({ data: [], error: null }),
      currentUser: signal(getMockProfile()),
      userRole: signal('CLIENTE'),
      currentUserValue: getMockProfile(),
      getNodos: jasmine.createSpy('getNodos').and.resolveTo({
        data: [{ id: 'node-1', name: 'Nodo Central', address: 'Av Colon 100', manager_name: 'Juan' }],
        error: null,
      }),
      getCategorias: jasmine.createSpy('getCategorias').and.resolveTo({ data: [], error: null }),
      getProductos: jasmine.createSpy('getProductos').and.resolveTo({ data: [], error: null }),
      getActiveBuyGroups: jasmine.createSpy('getActiveBuyGroups').and.resolveTo({ data: [], error: null }),
      listSavedCards: jasmine.createSpy('listSavedCards').and.resolveTo({ data: [], error: null }),
      getClientSavingsStats: jasmine.createSpy('getClientSavingsStats').and.resolveTo({ data: null, error: null }),
      logout: jasmine.createSpy('logout').and.resolveTo(),
    };

    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        { provide: AppFacadeService, useValue: mockAppFacadeService },
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: { queryParams: queryParamsSubject.asObservable(), snapshot: {} } },
        {
          provide: NavController,
          useValue: {
            navigateBack: jasmine.createSpy('navigateBack'),
            navigateForward: jasmine.createSpy('navigateForward'),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and resolve active node and user name from profile', fakeAsync(() => {
    tick();
    expect(component).toBeTruthy();
    expect(mockAppFacadeService.getNodos).toHaveBeenCalled();
    expect(component.activeNode?.name).toBe('Nodo Central');
    expect(component.userName).toBe('Ana Gómez');
    expect(component.userEmail).toBe('vecino@redeco.test');
  }));

  it('should handle profiles without default node, blank names, and null user emission', fakeAsync(() => {
    tick();
    currentUserSubject.next(getMockProfile({ first_name: '', last_name: '', default_node_id: undefined }));
    tick();
    expect(component.userName).toBe('Usuario');
    expect(component.activeNode).toBeNull();
    expect(component.isLoadingNode).toBeFalse();

    currentUserSubject.next(null);
    tick();
    expect(component.userName).toBe('');
    expect(component.userEmail).toBe('');
    expect(component.activeNode).toBeNull();
  }));

  it('should sync currentTab from valid queryParams and ignore invalid values', () => {
    queryParamsSubject.next({ tab: 'groups' });
    expect(component.currentTab()).toBe('groups');

    queryParamsSubject.next({ tab: 'config' });
    expect(component.currentTab()).toBe('config');

    queryParamsSubject.next({ tab: 'unknown' });
    expect(component.currentTab()).toBe('config');

    component.setTab('products');
    expect(mockRouter.navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({ queryParams: { tab: 'products' }, queryParamsHandling: 'merge' }),
    );
  });

  it('should set activeNode null when node id is missing and preserve null on error', fakeAsync(() => {
    tick();
    component.loadActiveNode('missing-id');
    tick();
    expect(component.activeNode).toBeNull();

    mockAppFacadeService.getNodos.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'error' },
    });
    component.loadActiveNode('node-1');
    tick();
    expect(component.isLoadingNode).toBeFalse();
  }));

  it('should logout and redirect to login', fakeAsync(() => {
    component.logout();
    tick();

    expect(mockAppFacadeService.logout).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  }));

  it('exposes the three sections and switches tab from the desktop nav', () => {
    expect(component.navItems.map((item) => item.tab)).toEqual(['products', 'groups', 'config']);
    const navButtons = fixture.nativeElement.querySelectorAll('nav[aria-label="Secciones"] button');
    expect(navButtons.length).toBe(3);

    (navButtons[1] as HTMLButtonElement).click();

    expect(mockRouter.navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({ queryParams: { tab: 'groups' } }),
    );

    component.currentTab.set('groups');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('nav[aria-label="Secciones"] [aria-current="page"]').textContent,
    ).toContain('Grupos');
  });
});
