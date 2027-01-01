import {
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import {
  PAGE_ACTIONS_WIDTH_PROPERTY,
  PageActionsWidthDirective,
} from './page-actions-width.directive';

@Component({
  standalone: true,
  imports: [PageActionsWidthDirective],
  // The header is Satori's custom element; the directive only needs the element to exist.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `<sat-app-header>
    @if (shown()) {
      <div appPageActionsWidth [style.width.px]="width()"></div>
    }
  </sat-app-header>`,
})
class HostComponent {
  readonly shown = signal(true);
  readonly width = signal(300);
}

describe('PageActionsWidthDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  const header = (): HTMLElement => fixture.nativeElement.querySelector('sat-app-header');
  const published = (): string => header().style.getPropertyValue(PAGE_ACTIONS_WIDTH_PROPERTY);

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it('puts the actions’ width on the header, and keeps it up to date as they resize', async () => {
    expect(published()).toBe('300px');

    fixture.componentInstance.width.set(480);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(published()).toBe('480px');
  });

  it('takes the width off the header when the actions go', () => {
    expect(published()).toBe('300px');

    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();

    expect(published()).toBe('');
  });
});
