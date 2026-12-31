import { componentWrapperDecorator } from '@storybook/angular';

/**
 * Shows a story in the dark colour scheme. The chart colours (`--nxs-chart-*`) and Satori's own
 * roles follow `color-scheme` through `light-dark()`, so under the Satori build
 * (`build-storybook:satori`) the whole story is dark. The default Material build compiles a light
 * theme only, so there only the chart colours change.
 */
export const darkScheme = componentWrapperDecorator(
  (story) =>
    `<div style="color-scheme: dark; background: var(--mat-sys-surface); color: var(--mat-sys-on-surface); padding: 16px">${story}</div>`,
);

/** A card-wide frame, as a chart sits in an Analytics card. */
export const cardWidth = componentWrapperDecorator(
  (story) => `<div style="inline-size: min(480px, 100vw - 32px)">${story}</div>`,
);
