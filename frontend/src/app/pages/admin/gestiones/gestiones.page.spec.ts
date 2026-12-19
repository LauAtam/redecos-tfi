import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { GestionesPage } from './gestiones.page';

describe('GestionesPage', () => {
  let component: GestionesPage;
  let fixture: ComponentFixture<GestionesPage>;
  let mockNavCtrl: jasmine.SpyObj<NavController>;

  beforeEach(async () => {
    mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateForward',
      'navigateBack',
    ]);

    await TestBed.configureTestingModule({
      imports: [GestionesPage],
      providers: [
        provideRouter([]),
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GestionesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should navigate forward to requested admin route', () => {
    component.navegarA('/admin/gestiones/nodos');
    expect(mockNavCtrl.navigateForward).toHaveBeenCalledWith('/admin/gestiones/nodos');

    component.navegarA('/admin/gestiones/logistica');
    expect(mockNavCtrl.navigateForward).toHaveBeenCalledWith('/admin/gestiones/logistica');
  });
});
