import { describe, it, expect, vi, beforeEach, type MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';
import {
  AiGatewayService,
  type AnomaliesResponse,
  type AuditAnomaly,
} from '@agentic-ui/shared/ai-client';
import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { AnalyticsAiAnomaliesComponent } from './analytics-ai-anomalies.component';

/** The AI audit anomalies tab, moved out of the Analytics page unchanged (Q4). */
describe('AnalyticsAiAnomaliesComponent', () => {
  let component: AnalyticsAiAnomaliesComponent;
  let fixture: ComponentFixture<AnalyticsAiAnomaliesComponent>;
  let mockAiGatewayService: {
    detectAnomalies: MockInstance<AiGatewayService['detectAnomalies']>;
  };

  /** A complete `AuditAnomaly`. */
  function anomaly(over: Partial<AuditAnomaly> = {}): AuditAnomaly {
    return {
      description: 'Test anomaly',
      severity: 'high',
      events: ['documentRemoved'],
      timestamp: '2026-09-22T10:00:00Z',
      ...over,
    };
  }

  beforeEach(() => {
    mockAiGatewayService = { detectAnomalies: vi.fn<AiGatewayService['detectAnomalies']>() };
    TestBed.configureTestingModule({
      imports: [AnalyticsAiAnomaliesComponent, NoopAnimationsModule, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AiGatewayService, useValue: mockAiGatewayService },
      ],
    });
    fixture = TestBed.createComponent(AnalyticsAiAnomaliesComponent);
    component = fixture.componentInstance;
  });

  describe('runAnomalyDetection', () => {
    it('should call AI gateway with current time range signal value', () => {
      const mockResponse = {
        anomalies: [anomaly()],
        summary: 'Test summary',
      };
      component.aiAnomalyTimeRange.set('7d');
      mockAiGatewayService.detectAnomalies.mockReturnValue(of(mockResponse));

      component.runAnomalyDetection();

      expect(mockAiGatewayService.detectAnomalies).toHaveBeenCalledWith('7d');
    });

    it('should update anomalies and summary on success', () => {
      const mockResponse = {
        anomalies: [
          anomaly({ description: 'Test anomaly 1' }),
          anomaly({
            description: 'Test anomaly 2',
            severity: 'medium',
            timestamp: '2026-09-22T11:00:00Z',
          }),
        ],
        summary: 'Found 2 anomalies in the last 24 hours',
      };
      mockAiGatewayService.detectAnomalies.mockReturnValue(of(mockResponse));

      component.runAnomalyDetection();

      expect(component.aiAnomalies()).toEqual(mockResponse.anomalies);
      expect(component.aiAnomalySummary()).toBe(mockResponse.summary);
      expect(component.aiAnomalyLoading()).toBe(false);
    });

    it('should handle errors with translated error message and clear anomalies', () => {
      mockAiGatewayService.detectAnomalies.mockReturnValue(
        throwError(() => new Error('API Error')),
      );

      component.runAnomalyDetection();

      expect(component.aiAnomalies()).toEqual([]);
      // The English the real catalogue serves for `admin.message.failed-to-detect-anomalies`, so
      // this asserts what a user reads rather than the key a developer typed.
      expect(component.aiAnomalySummary()).toBe('Failed to detect anomalies');
      expect(component.aiAnomalyLoading()).toBe(false);
    });

    it('should set loading state correctly during async operation', () => {
      // A pending `Subject`, not `of(...)`. With a synchronous observable the response lands during
      // `subscribe()` and the flag is already back to false, so the test only ever saw false at both
      // ends — deleting `aiAnomalyLoading.set(true)` from `runAnomalyDetection` would have left it
      // green. The `true` assertion in the middle is the one that makes this test earn its name.
      const pending = new Subject<AnomaliesResponse>();
      mockAiGatewayService.detectAnomalies.mockReturnValue(pending.asObservable());

      expect(component.aiAnomalyLoading()).toBe(false);

      component.runAnomalyDetection();
      expect(component.aiAnomalyLoading()).toBe(true);

      pending.next({ anomalies: [], summary: 'No anomalies detected' });
      expect(component.aiAnomalyLoading()).toBe(false);
    });
  });

  describe('severity', () => {
    it('maps high and medium as they are, anything else to low', () => {
      expect(component.severity('high')).toBe('high');
      expect(component.severity('medium')).toBe('medium');
      expect(component.severity('low')).toBe('low');
      expect(component.severity('unexpected')).toBe('low');
    });

    it('marks each card with its severity, so the colour comes from a token, not an inline hex', async () => {
      mockAiGatewayService.detectAnomalies.mockReturnValue(
        of({
          anomalies: [
            anomaly({ description: 'a', severity: 'high' }),
            anomaly({ description: 'b', severity: 'medium' }),
            // A severity the server should not send, as `severity()` still guards against.
            anomaly({ description: 'c', severity: 'other' as AuditAnomaly['severity'] }),
          ],
          summary: 'Found 3',
        }),
      );
      component.runAnomalyDetection();
      fixture.detectChanges();
      await fixture.whenStable();

      const cards = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.anomaly-card'),
      ];
      expect(cards.map((c) => c.dataset['severity'])).toEqual(['high', 'medium', 'low']);
      expect(cards.every((c) => !c.getAttribute('style'))).toBe(true);
    });
  });
});
