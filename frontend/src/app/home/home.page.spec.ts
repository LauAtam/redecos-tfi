import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { signal } from '@angular/core';
import { BehaviorSubject, of } from 'rxjs';
import { HomePage } from './home.page';
import { AppFacadeService } from '../app-facade.service';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;
  let mockAppFacadeService: any;
  let mockRouter: any;
  let currentUserSubject: BehaviorSubject<any>;

  beforeEach(async () => {
    currentUserSubject = new BehaviorSubject<any>({
      id: 'user-123',
      role: 'CLIENTE',
      default_node_id: 'node-1',
    });

    mockRouter = {
      navigate: jasmine.createSpy('navigate'),
      events: of(),
      createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
      serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/'),
    };

    mockAppFacadeService = {
      currentUser$: currentUserSubject.asObservable(),
      currentUser: signal({ id: 'user-123', role: 'CLIENTE', default_node_id: 'node-1' }),
      userRole: signal('CLIENTE'),
      currentUserValue: { id: 'user-123', role: 'CLIENTE', default_node_id: 'node-1' },
      getNodos: jasmine.createSpy('getNodos').and.returnValue(
        Promise.resolve({
          data: [{ id: 'node-1', name: 'Nodo Central', address: 'Av Colon 100', manager_name: 'Juan' }],
          error: null,
        }),
      ),
      getCategorias: jasmine.createSpy('getCategorias').and.returnValue(
        Promise.resolve({ data: [], error: null }),
      ),
      getProductos: jasmine.createSpy('getProductos').and.returnValue(
        Promise.resolve({ data: [], error: null }),
      ),
      getActiveBuyGroups: jasmine.createSpy('getActiveBuyGroups').and.returnValue(
        Promise.resolve({ data: [], error: null }),
      ),
      listSavedCards: jasmine.createSpy('listSavedCards').and.returnValue(
        Promise.resolve({ data: [], error: null }),
      ),
      getClientSavingsStats: jasmine.createSpy('getClientSavingsStats').and.returnValue(
        Promise.resolve({ data: null, error: null }),
      ),
      logout: jasmine.createSpy('logout').and.returnValue(Promise.resolve()),
    };

    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        { provide: AppFacadeService, useValue: mockAppFacadeService },
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: { queryParams: of({}), snapshot: {} } },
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

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should resolve active node from default_node_id', fakeAsync(() => {
    tick();
    expect(mockAppFacadeService.getNodos).toHaveBeenCalled();
    expect(component.activeNode).toBeDefined();
    expect(component.activeNode!.name).toBe('Nodo Central');
  }));

  it('should logout and redirect to login', fakeAsync(() => {
    component.logout();
    tick();

    expect(mockAppFacadeService.logout).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  }));
});
