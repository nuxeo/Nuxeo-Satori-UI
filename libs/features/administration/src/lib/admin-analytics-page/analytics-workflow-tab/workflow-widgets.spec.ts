import { describe, expect, it } from 'vitest';
import { analyticsFixture } from '@agentic-ui/shared/testing';

import {
  readActorDurations,
  readActorTasks,
  readGroups,
  readWorkflowModels,
} from '../../analytics-data/analytics-answers';
import {
  actionsData,
  formatAnalyticsDuration,
  initiatorsData,
  taskDurationData,
  taskLabel,
  translatedName,
  workflowModelLabel,
  type AnalyticsTranslate,
} from './workflow-widgets';

/** A catalogue with two workflow keys; anything else comes back as the key, as ngx-translate's `instant` does. */
const CATALOGUE: Record<string, unknown> = {
  'wf.serialDocumentReview.SerialDocumentReview': 'Serial Document Review',
  'wf.parallelDocumentReview.consolidate.title': 'Consolidate Review',
  'wf.parallelDocumentReview': { consolidate: { title: 'Consolidate Review' } },
  'wf.blank': '   ',
};
const translate: AnalyticsTranslate = (key, params) => {
  if (key === 'admin.analytics.workflow.actions.row')
    return `${params?.['user']}: ${params?.['task']}`;
  return key in CATALOGUE ? CATALOGUE[key] : key;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('translatedName', () => {
  it('gives the catalogue text for a key it has', () => {
    expect(translatedName(translate, 'wf.serialDocumentReview.SerialDocumentReview', 'x')).toBe(
      'Serial Document Review',
    );
  });

  it('gives the fallback for a key with no text, a group of messages, a blank text or a blank key', () => {
    expect(translatedName(translate, 'wf.custom.title', 'CustomFlow')).toBe('CustomFlow');
    expect(translatedName(translate, 'wf.parallelDocumentReview', 'fb')).toBe('fb');
    expect(translatedName(translate, 'wf.blank', 'fb')).toBe('fb');
    expect(translatedName(translate, '  ', 'fb')).toBe('fb');
  });
});

describe('workflowModelLabel and taskLabel', () => {
  it('translate the model title, and fall back to the model name (its technical name)', () => {
    expect(
      workflowModelLabel(
        { name: 'SerialDocumentReview', title: 'wf.serialDocumentReview.SerialDocumentReview' },
        translate,
      ),
    ).toBe('Serial Document Review');
    expect(
      workflowModelLabel(
        { name: 'ParallelDocumentReview', title: 'wf.parallelDocumentReview.title' },
        translate,
      ),
    ).toBe('ParallelDocumentReview');
  });

  it('translate a task key, and fall back to the key the server sent', () => {
    expect(taskLabel('wf.parallelDocumentReview.consolidate.title', translate)).toBe(
      'Consolidate Review',
    );
    expect(taskLabel('wf.custom.review', translate)).toBe('wf.custom.review');
  });

  it('label the typical sample’s models (943): the sample titles have no English, so the names show', () => {
    const models = readWorkflowModels(
      analyticsFixture('typical-12m', 'W1-workflow-models').response,
    );
    expect(models?.map((m) => workflowModelLabel(m, translate))).toEqual([
      'ParallelDocumentReview',
      'SerialDocumentReview',
    ]);
  });
});

describe('formatAnalyticsDuration', () => {
  it('writes days, hours and minutes, leaving out the parts that are 0', () => {
    expect(formatAnalyticsDuration(2 * DAY + 3 * HOUR + 5 * MINUTE, 'en', '<1')).toBe(
      '2 days, 3 hours, 5 minutes',
    );
    expect(formatAnalyticsDuration(DAY + MINUTE, 'en', '<1')).toBe('1 day, 1 minute');
    expect(formatAnalyticsDuration(HOUR, 'en', '<1')).toBe('1 hour');
    expect(formatAnalyticsDuration(2 * MINUTE, 'en', '<1')).toBe('2 minutes');
  });

  it('drops seconds, rounding down as Web UI does', () => {
    expect(formatAnalyticsDuration(HOUR - 1, 'en', '<1')).toBe('59 minutes');
    expect(formatAnalyticsDuration(118_859, 'en', '<1')).toBe('1 minute');
  });

  it('is the under-a-minute text below a minute, and for a value that is not a number', () => {
    expect(formatAnalyticsDuration(59_999, 'en', 'Less than a minute')).toBe('Less than a minute');
    expect(formatAnalyticsDuration(0, 'en', 'Less')).toBe('Less');
    expect(formatAnalyticsDuration(Number.NaN, 'en', 'Less')).toBe('Less');
    expect(formatAnalyticsDuration(-5 * MINUTE, 'en', 'Less')).toBe('Less');
  });

  it('follows the language: units, plurals and the list come from Intl', () => {
    // French puts a no-break space between a number and its unit.
    expect(
      formatAnalyticsDuration(2 * DAY + 3 * HOUR + 5 * MINUTE, 'fr', '<1').replace(/\s/g, ' '),
    ).toBe('2 jours, 3 heures et 5 minutes');
    expect(formatAnalyticsDuration(DAY, 'de', '<1')).toBe('1 Tag');
  });
});

describe('the widgets on 943’s typical sample', () => {
  it('W3: one slice per initiator, in the server’s order', () => {
    const groups = readGroups(analyticsFixture('typical-12m', 'W3-initiators').response);
    const data = initiatorsData(groups!);
    expect(data).toHaveLength(10);
    expect(data[0]).toEqual({ label: 'user-01', value: 7 });
    expect(data.map((d) => d.value)).toEqual([7, 4, 2, 2, 1, 1, 1, 1, 1, 1]);
    // The summary's total keeps the starts past the tenth user.
    expect(groups!.total).toBe(27);
  });

  it('W4: one bar per user and task, each task name translated or left as sent', () => {
    const read = readActorTasks(analyticsFixture('typical-12m', 'W4-actions-per-user').response);
    const data = actionsData(read!.actors, translate);
    expect(data.slice(0, 3)).toEqual([
      { label: 'user-01: wf.parallelDocumentReview.chooseParticipants.title', value: 4 },
      { label: 'user-01: Consolidate Review', value: 2 },
      { label: 'user-01: wf.parallelDocumentReview.give_opinion.title', value: 1 },
    ]);
    // Every bar is one user's tasks of one name: they add up to the users' own counts.
    const shown = read!.actors.reduce((n, a) => n + a.count, 0);
    expect(data.reduce((n, d) => n + d.value, 0)).toBe(shown);
    expect(data.every((d) => d.value >= 1)).toBe(true);
  });

  it('W5: one bar per user with an average, in milliseconds', () => {
    const read = readActorDurations(
      analyticsFixture('typical-12m', 'W5-avg-task-duration').response,
    );
    const data = taskDurationData(read!.actors);
    expect(data).toHaveLength(10);
    expect(data[0].label).toBe('user-01');
    expect(data[0].value).toBeCloseTo(1_936_996.18, 1);
  });

  it('W5: a user with no average is left out', () => {
    expect(
      taskDurationData([
        { actor: 'a', count: 1, averageMs: null },
        { actor: 'b', count: 2, averageMs: 5 },
      ]),
    ).toEqual([{ label: 'b', value: 5 }]);
  });

  it('the empty sample has nothing to draw', () => {
    const initiators = readGroups(analyticsFixture('empty-30d', 'W3-initiators').response);
    const actions = readActorTasks(analyticsFixture('empty-30d', 'W4-actions-per-user').response);
    const durations = readActorDurations(
      analyticsFixture('empty-30d', 'W5-avg-task-duration').response,
    );
    expect(initiatorsData(initiators!)).toEqual([]);
    expect(actionsData(actions!.actors, translate)).toEqual([]);
    expect(taskDurationData(durations!.actors)).toEqual([]);
  });
});
