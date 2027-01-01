import type { Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, Subject, concat, map, merge, of, switchMap } from 'rxjs';

import type { AnalyticsAnswer } from './analytics-data.service';

/**
 * One widget's state. `empty` is `ready` with nothing to draw (the widget decides, through `isEmpty`), and
 * `forbidden` is the server refusing this user the history: the card shows "You don't have access to this data",
 * not an error.
 */
export type AnalyticsWidgetState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'empty'; readonly data: T }
  | { readonly status: 'forbidden' }
  | { readonly status: 'error' };

export interface AnalyticsWidget<T> {
  readonly state: Signal<AnalyticsWidgetState<T>>;
  /** Ask again with the current parameters (the card's Try again). */
  reload(): void;
}

const LOADING = { status: 'loading' } as const;

/**
 * Wires one widget to its parameters (the range, and the workflow model on the Workflow tab). Each change starts
 * a new request and **drops the answer to the previous one** (`switchMap` unsubscribes it), so a slow answer for an
 * old range can never replace the answer for the new one (D5). `null` parameters (nothing selected yet) stay
 * `loading` and send nothing.
 *
 * Call it in an injection context (a component field initialiser): `toObservable` and `toSignal` tie the
 * subscription to that context, so it ends when the component is destroyed.
 */
export function analyticsWidget<P, T>(
  params: Signal<P | null>,
  load: (params: P) => Observable<AnalyticsAnswer<T>>,
  isEmpty: (data: T) => boolean,
): AnalyticsWidget<T> {
  const reloads = new Subject<void>();
  const asked = merge(toObservable(params), reloads.pipe(map(() => params())));
  const state = toSignal(
    asked.pipe(
      switchMap((p) =>
        p === null
          ? of(LOADING)
          : concat(of(LOADING), load(p).pipe(map((answer) => widgetState(answer, isEmpty)))),
      ),
    ),
    { initialValue: LOADING as AnalyticsWidgetState<T> },
  );
  return { state, reload: () => reloads.next() };
}

/** An answer as a widget state. */
export function widgetState<T>(
  answer: AnalyticsAnswer<T>,
  isEmpty: (data: T) => boolean,
): AnalyticsWidgetState<T> {
  switch (answer.kind) {
    case 'ready':
      return isEmpty(answer.data)
        ? { status: 'empty', data: answer.data }
        : { status: 'ready', data: answer.data };
    case 'forbidden':
      return { status: 'forbidden' };
    default:
      return { status: 'error' };
  }
}

/** The message key the card shows when the server refuses this user the history (`en.json`). */
export const ANALYTICS_NO_ACCESS_KEY = 'admin.analytics.no-access';

/**
 * What the widget card (`nxs-widget-card`, NXSAT-945) is given for a state: its `state` input, and the message key
 * to put in its `emptyMessage` when it is not the card's default. A refusal is shown as the card's empty state with
 * the no-access message: there is nothing to retry, so it is not an error with Try again.
 */
export function analyticsCardInputs(state: AnalyticsWidgetState<unknown>): {
  readonly state: 'loading' | 'ready' | 'empty' | 'error';
  readonly emptyMessageKey?: string;
} {
  switch (state.status) {
    case 'forbidden':
      return { state: 'empty', emptyMessageKey: ANALYTICS_NO_ACCESS_KEY };
    case 'ready':
    case 'empty':
    case 'loading':
    case 'error':
      return { state: state.status };
  }
}

/** Emptiness rules for the widget shapes: no groups, every count 0, or no number. */
export const analyticsEmpty = {
  groups: (d: { readonly total: number }) => d.total === 0,
  count: (n: number) => n === 0,
  list: (d: readonly unknown[]) => d.length === 0,
  actors: (d: { readonly actors: readonly unknown[] }) => d.actors.length === 0,
  average: (d: { readonly averageMs: number | null }) => d.averageMs === null,
} as const;
