import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { NodoDashboardPage } from './nodo-dashboard.page';
import { AppFacadeService } from '../../../app-facade.service';

describe('NodoDashboardPage', () => {
  let component: NodoDashboardPage;
  let fixture: ComponentFixture<NodoDashboardPage>;
  let mockFacade: any;
  let mockRouter: {
    navigate: jasmine.Spy;
    events: any;
    createUrlTree: jasmine.Spy;
    serializeUrl: jasmine.Spy;
  };

  beforeEach(async () => {
    mockRouter = {
      navigate: jasmine.createSpy('navigate'),
      events: of(),
      createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
      serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/'),
    };
    mockFacade = {
      currentUserValue: { id: 'nodo-1', role: 'NODO', default_node_id: 'node-1' },
      getNodeDashboardStats: jasmine.createSpy('getNodeDashboardStats').and.returnValue(
        Promise.resolve({
          data: {
            node: { name: 'Nodo Centro', address: 'Av Colon 10', manager_name: 'Carlos' },
            stats: {
              processingOrderCount: 1,
              shippedCount: 2,
              readyForPickupCount: 3,
              totalSales: 5000,
              totalEarnings: 500,
            },
          },
          error: null,
        }),
      ),
      logout: jasmine.createSpy('logout').and.returnValue(Promise.resolve()),
    };

    await TestBed.configureTestingModule({
      imports: [NodoDashboardPage],
      providers: [
        { provide: AppFacadeService, useValue: mockFacade },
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

    fixture = TestBed.createComponent(NodoDashboardPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and load node stats on init', fakeAsync(() => {
    tick();
    expect(component.nodeName).toBe('Nodo Centro');
    expect(component.readyForPickupCount).toBe(3);
  }));

  it('should logout and navigate to /login', fakeAsync(() => {
    component.logout();
    tick();
    expect(mockFacade.logout).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  }));
});
