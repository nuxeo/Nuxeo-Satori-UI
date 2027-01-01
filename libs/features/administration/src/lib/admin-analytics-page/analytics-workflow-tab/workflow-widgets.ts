/**
 * The Workflow tab's numbers as chart data and text (NXSAT-950). Pure functions over 946's answers, so every mapping
 * is tested on 943's sample responses without a component.
 *
 * Names: workflow models and tasks carry the server's message keys (`wf.serialDocumentReview.SerialDocumentReview`,
 * `wf.parallelDocumentReview.consolidate.title`), which Web UI translates with its catalogue. Here the app's catalogue
 * does the same through `translate`; a key it has no text for shows the technical name instead.
 */

import type {
  AnalyticsActorDuration,
  AnalyticsActorTasks,
  AnalyticsGroups,
  AnalyticsWorkflowModel,
} from '../../analytics-data/analytics-answers';

/** Looks a key up in the catalogue: the text, or the key itself when there is none (ngx-translate's `instant`). */
export type AnalyticsTranslate = (key: string, params?: Record<string, unknown>) => unknown;

/** One bar or slice: a label already translated, and its value. */
export interface AnalyticsWorkflowDatum {
  readonly label: string;
  readonly value: number;
}

/** Shown under a minute: the duration format has no smaller unit (the ticket's days, hours and minutes). */
export const UNDER_A_MINUTE_KEY = 'admin.analytics.workflow.under-a-minute';

/**
 * A message key's text, or `fallback` when the catalogue has none. ngx-translate answers a missing key with the key
 * itself, and a key that names a group of messages (`wf.serialDocumentReview`) with an object; both are "no text".
 */
export function translatedName(
  translate: AnalyticsTranslate,
  key: string,
  fallback: string,
): string {
  if (key.trim() === '') return fallback;
  const text = translate(key);
  return typeof text === 'string' && text.trim() !== '' && text !== key ? text : fallback;
}

/** A workflow model's name for the select: its title translated, else the model's technical name. */
export function workflowModelLabel(
  model: AnalyticsWorkflowModel,
  translate: AnalyticsTranslate,
): string {
  return translatedName(translate, model.title, model.name);
}

/** A task's name: its key translated, else the key as the server sent it (the task's technical name). */
export function taskLabel(key: string, translate: AnalyticsTranslate): string {
  return translatedName(translate, key, key);
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

/**
 * A duration in days, hours and minutes, in `locale`: "2 days, 3 hours, 5 minutes" in English, "2 jours, 3 heures et
 * 5 minutes" in French. Parts that are 0 are left out, as Web UI does; seconds are dropped (rounded down, as Web UI
 * rounds). Under a minute it is `underAMinute`.
 *
 * The units and their plurals come from the browser's `Intl` (CLDR), not from catalogue strings, for the reason
 * `formatRelativeTime` gives: a `{{ count }} days` key cannot express the plural rules of most shipped languages.
 */
export function formatAnalyticsDuration(ms: number, locale: string, underAMinute: string): string {
  if (!Number.isFinite(ms) || ms < MINUTE_MS) return underAMinute;
  const total = Math.floor(ms / MINUTE_MS);
  const parts: [number, 'day' | 'hour' | 'minute'][] = [
    [Math.floor(total / DAY_MINUTES), 'day'],
    [Math.floor((total % DAY_MINUTES) / HOUR_MINUTES), 'hour'],
    [total % HOUR_MINUTES, 'minute'],
  ];
  const words = parts
    .filter(([n]) => n > 0)
    .map(([n, unit]) =>
      new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(n),
    );
  return new Intl.ListFormat(locale, { type: 'unit', style: 'long' }).format(words);
}

/** W3: one slice per user who started workflows, in the server's order. The user is shown by id, as Web UI. */
export function initiatorsData(groups: AnalyticsGroups): readonly AnalyticsWorkflowDatum[] {
  return groups.groups.map((g) => ({ label: g.key, value: g.count }));
}

/**
 * W4: one bar per user and task they ended ("Administrator: Consolidate Review"), users in the server's order (most
 * tasks first) and each user's tasks in theirs. Web UI draws the same counts as grouped bars.
 */
export function actionsData(
  actors: readonly AnalyticsActorTasks[],
  translate: AnalyticsTranslate,
): readonly AnalyticsWorkflowDatum[] {
  return actors.flatMap((actor) =>
    actor.tasks.map((task) => ({
      label: String(
        translate('admin.analytics.workflow.actions.row', {
          user: actor.actor,
          task: taskLabel(task.key, translate),
        }),
      ),
      value: task.count,
    })),
  );
}

/** W5: one bar per user with an average (milliseconds; formatted as a duration). A user with no number is left out. */
export function taskDurationData(
  actors: readonly AnalyticsActorDuration[],
): readonly AnalyticsWorkflowDatum[] {
  return actors.flatMap((a) =>
    a.averageMs === null ? [] : [{ label: a.actor, value: a.averageMs }],
  );
}
