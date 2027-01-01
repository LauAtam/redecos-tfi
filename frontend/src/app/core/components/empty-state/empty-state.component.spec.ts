import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EmptyStateComponent } from './empty-state.component';

describe('EmptyStateComponent', () => {
  let component: EmptyStateComponent;
  let fixture: ComponentFixture<EmptyStateComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmptyStateComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(EmptyStateComponent);
    component = fixture.componentInstance;
  });

  it('should render neutral empty state without action button', () => {
    fixture.componentRef.setInput('title', 'Sin resultados');
    fixture.componentRef.setInput('description', 'Probá otro filtro.');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Sin resultados');
    expect(fixture.nativeElement.textContent).toContain('Probá otro filtro.');
    expect(fixture.nativeElement.querySelector('ion-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('should render error tone with alert role and emit action on retry click', () => {
    const spy = spyOn(component.action, 'emit');
    fixture.componentRef.setInput('title', 'Error de carga');
    fixture.componentRef.setInput('tone', 'error');
    fixture.componentRef.setInput('actionLabel', 'Reintentar');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
    const btn = fixture.nativeElement.querySelector('ion-button') as HTMLElement;
    expect(btn.textContent).toContain('Reintentar');
    btn.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('should use the refresh icon by default and a custom action icon when provided', () => {
    fixture.componentRef.setInput('title', 'Sin grupos');
    fixture.componentRef.setInput('actionLabel', 'Ver catálogo');
    fixture.detectChanges();
    const icon = () => fixture.nativeElement.querySelector('ion-button ion-icon') as HTMLElement & { name: string };
    expect(icon().name).toBe('refresh-outline');

    fixture.componentRef.setInput('actionIcon', 'storefront-outline');
    fixture.detectChanges();
    expect(icon().name).toBe('storefront-outline');
  });
});
