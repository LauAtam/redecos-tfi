import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AppComponent } from './app.component';

@Component({ standalone: true, template: '' })
class DummyRouteComponent {}

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([{ path: 'test-route', component: DummyRouteComponent }])],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render fluid ion-app shell containing ion-router-outlet', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const ionApp = fixture.nativeElement.querySelector('ion-app');
    const outlet = fixture.nativeElement.querySelector('ion-router-outlet');
    expect(ionApp).not.toBeNull();
    expect(ionApp.classList.contains('w-full')).toBeTrue();
    expect(outlet).not.toBeNull();
  });

  it('should blur active HTMLElement on NavigationStart to avoid aria-hidden focus warnings', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const router = TestBed.inject(Router);
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    btn.focus();
    expect(document.activeElement).toBe(btn);

    try {
      await router.navigateByUrl('/test-route');
      expect(document.activeElement).not.toBe(btn);
    } finally {
      btn.remove();
    }
  });
});
