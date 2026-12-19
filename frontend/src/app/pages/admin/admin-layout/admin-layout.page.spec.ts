import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminLayoutPage } from './admin-layout.page';

describe('AdminLayoutPage', () => {
  let component: AdminLayoutPage;
  let fixture: ComponentFixture<AdminLayoutPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminLayoutPage],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminLayoutPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and render admin navigation tab bar', () => {
    expect(component).toBeTruthy();
    expect(fixture.nativeElement.querySelector('ion-tabs')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('ion-tab-button').length).toBe(2);
  });
});
