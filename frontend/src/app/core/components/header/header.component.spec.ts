import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { HeaderComponent } from './header.component';

describe('HeaderComponent', () => {
  let component: HeaderComponent;
  let fixture: ComponentFixture<HeaderComponent>;
  let navCtrlSpy: jasmine.SpyObj<NavController>;

  beforeEach(async () => {
    navCtrlSpy = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [HeaderComponent],
      providers: [provideRouter([]), { provide: NavController, useValue: navCtrlSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(HeaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render title and emit customBack or navigate back using defaultHref', () => {
    const backSpy = spyOn(component.customBack, 'emit');
    component.title = 'Redeco';
    component.showCustomBack = true;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Redeco');
    component.onBackClick();
    expect(backSpy).toHaveBeenCalledTimes(1);

    component.showCustomBack = false;
    component.defaultHref = '/login';
    component.onBackClick();
    expect(navCtrlSpy.navigateBack).toHaveBeenCalledWith('/login');

    component.defaultHref = null;
    component.onBackClick();
    expect(navCtrlSpy.navigateBack).toHaveBeenCalledTimes(1);
  });

  it('should emit logout and navigate to admin profile on avatar click', () => {
    const logoutSpy = spyOn(component.logout, 'emit');

    component.onLogout();
    expect(logoutSpy).toHaveBeenCalledTimes(1);

    component.onAvatarClick();
    expect(navCtrlSpy.navigateForward).toHaveBeenCalledWith('/admin/perfil');
  });
});
