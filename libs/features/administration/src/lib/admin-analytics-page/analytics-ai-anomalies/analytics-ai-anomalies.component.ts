import { UpperCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AiGatewayService, type AuditAnomaly } from '@agentic-ui/shared/ai-client';

/** How an anomaly's severity is drawn: the stripe and label colour come from Satori's status tokens. */
export type AnomalySeverityTone = 'high' | 'medium' | 'low';

/**
 * The AI audit anomalies tab of Analytics, kept as it was before NXSAT-947 (user decision Q4): it scans with its own
 * time window (24 hours, 7 or 30 days), not the page's Date range. Moved out of the page so the page is only its
 * frame; the severity colours are Satori tokens instead of hex values.
 */
@Component({
  selector: 'lib-analytics-ai-anomalies',
  standalone: true,
  imports: [
    UpperCasePipe,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  templateUrl: './analytics-ai-anomalies.component.html',
  styleUrl: './analytics-ai-anomalies.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsAiAnomaliesComponent {
  private readonly aiGateway = inject(AiGatewayService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly aiAnomalies = signal<AuditAnomaly[]>([]);
  readonly aiAnomalySummary = signal('');
  readonly aiAnomalyLoading = signal(false);
  readonly aiAnomalyTimeRange = signal<'24h' | '7d' | '30d'>('24h');

  runAnomalyDetection(): void {
    this.aiAnomalyLoading.set(true);
    this.aiGateway
      .detectAnomalies(this.aiAnomalyTimeRange())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.aiAnomalies.set(res.anomalies);
          this.aiAnomalySummary.set(res.summary);
          this.aiAnomalyLoading.set(false);
        },
        error: () => {
          this.aiAnomalies.set([]);
          this.aiAnomalySummary.set(
            this.translate.instant('admin.message.failed-to-detect-anomalies'),
          );
          this.aiAnomalyLoading.set(false);
        },
      });
  }

  /** `high` and `medium` as they are; anything else is drawn as `low`, as before. */
  severity(severity: string): AnomalySeverityTone {
    return severity === 'high' || severity === 'medium' ? severity : 'low';
  }
}
