import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { RestrictedPage } from './restricted.page';

describe('RestrictedPage', () => {
  let component: RestrictedPage;
  let fixture: ComponentFixture<RestrictedPage>;

  beforeEach(async () => {
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [RestrictedPage],
      providers: [
        provideRouter([]),
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RestrictedPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and render restricted access page content', () => {
    expect(component).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-header')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('ion-button').length).toBeGreaterThan(0);
  });
});
