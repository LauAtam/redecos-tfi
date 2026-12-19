import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { FaqPage } from './faq.page';

describe('FaqPage', () => {
  let component: FaqPage;
  let fixture: ComponentFixture<FaqPage>;

  beforeEach(async () => {
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [FaqPage],
      providers: [
        provideRouter([]),
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FaqPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and expose FAQ categories', () => {
    expect(component).toBeTruthy();
    expect(component.faqs.length).toBe(4);
    expect(component.faqs.map((section) => section.category)).toEqual([
      'Generalidades',
      'Compras y Pagos',
      'Retiros y Logística',
      'Mi Cuenta y Privacidad',
    ]);
  });

  it('should include collapsed questions referencing singular Redeco branding', () => {
    const allQuestions = component.faqs.flatMap((section) => section.questions);
    expect(allQuestions.length).toBe(7);
    expect(allQuestions.every((item) => item.open === false)).toBeTrue();
    expect(allQuestions[0].q).toContain('Redeco');
    expect(fixture.nativeElement.textContent).toContain('Generalidades');
  });
});
