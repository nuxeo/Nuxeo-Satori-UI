import { Directive, inject, TemplateRef } from '@angular/core';

import type { NxsViewerRotations } from '../viewer-controls/viewer-controls-math';

/**
 * A button the viewer's note can carry, such as Undo after Add to Clipboard. The note then stays up
 * longer, and while the pointer is on it or focus is in it, so a keyboard user can reach it.
 */
export interface NxsViewerNoteAction {
  /** The button's visible text ("Undo"), already translated. */
  readonly label: string;
  /**
   * The button's accessible name, when its text alone does not say what it does ("Undo adding
   * “Report.pdf” to the clipboard"). It must start with `label`, so speech input finds it by what it shows.
   */
  readonly accessibleName?: string;
  /** Runs when the button is pressed. The note closes first and focus returns to the viewer. */
  readonly run: () => void;
}

/** The file position and the viewer's actions, for the title bar. */
export interface NxsViewerTitleBar {
  /** The file on screen, from 0. */
  readonly index: number;
  /** How many files the viewer steps through. */
  readonly count: number;
  /**
   * The page on screen, from 1, as the page indicator shows it: 1 for a file without pages. A
   * link to the file can carry it, so it opens there (`NxsViewerOpenRequest.page`).
   */
  readonly page: number;
  /** Whether Previous file can go back: not on the first file, nor while a property is edited. */
  readonly canPrevious: boolean;
  /** Whether Next file can go on: not on the last file, nor while a property is edited. */
  readonly canNext: boolean;
  /** Whether the Properties panel is open, for the Properties toggle's pressed state. */
  readonly propertiesOpen: boolean;
  /** Whether the viewer is in browser full screen, for the Full screen button. */
  readonly fullscreen: boolean;
  /** Goes to the previous file, if it can. */
  readonly previous: () => void;
  /** Goes to the next file, if it can. */
  readonly next: () => void;
  /** Opens or closes the Properties panel. */
  readonly toggleProperties: () => void;
  /** Enters or leaves browser full screen, or says it is not available. */
  readonly toggleFullscreen: () => void;
  /** Closes the viewer. */
  readonly close: () => void;
  /**
   * Shows a short message at the bottom of the viewer for 3.2 seconds ("Link copied"), or, with
   * an `action`, for 8 seconds and with that button in it.
   */
  readonly note: (text: string, action?: NxsViewerNoteAction) => void;
}

/** What a projected `[nxsViewerTitleBar]` template receives: `let-bar` is the title bar state. */
export interface NxsViewerTitleBarContext {
  readonly $implicit: NxsViewerTitleBar;
}

/** The file on screen and how to show it, for the stage. */
export interface NxsViewerStage {
  /** The file on screen, from 0. */
  readonly index: number;
  /** The page on screen, from 1. */
  readonly page: number;
  /** The zoom, in percent. */
  readonly zoom: number;
  /** Each page's clockwise turn, by page number; a page not in the map is upright. */
  readonly rotations: NxsViewerRotations;
}

/** What a projected `[nxsViewerStage]` template receives: `let-stage` is the stage state. */
export interface NxsViewerStageContext {
  readonly $implicit: NxsViewerStage;
}

/** What a projected `[nxsViewerProperties]` template receives. */
export interface NxsViewerPropertiesContext {
  /** The file on screen, from 0; the same as `index`. */
  readonly $implicit: number;
  /** The file on screen, from 0. */
  readonly index: number;
}

/**
 * The viewer's title bar: `<ng-template nxsViewerTitleBar let-bar>…</ng-template>`. The template
 * draws the file location, Previous and Next file, the name and the actions, and calls the
 * context's functions; the viewer gives it the 64px bar along the top.
 */
@Directive({ selector: 'ng-template[nxsViewerTitleBar]', standalone: true })
export class NxsViewerTitleBarDirective {
  readonly template = inject<TemplateRef<NxsViewerTitleBarContext>>(TemplateRef);

  static ngTemplateContextGuard(
    _directive: NxsViewerTitleBarDirective,
    _context: unknown,
  ): _context is NxsViewerTitleBarContext {
    return true;
  }
}

/**
 * The file itself: `<ng-template nxsViewerStage let-stage>…</ng-template>`. For a paged document,
 * mark each page's element with `data-nxs-viewer-page="N"`: the viewer scrolls to it and reads
 * the page on screen from where those elements are. Apply `zoom` and `rotations` to the pages.
 */
@Directive({ selector: 'ng-template[nxsViewerStage]', standalone: true })
export class NxsViewerStageDirective {
  readonly template = inject<TemplateRef<NxsViewerStageContext>>(TemplateRef);

  static ngTemplateContextGuard(
    _directive: NxsViewerStageDirective,
    _context: unknown,
  ): _context is NxsViewerStageContext {
    return true;
  }
}

/**
 * The Properties panel's content: `<ng-template nxsViewerProperties let-index>…</ng-template>`,
 * usually an `nxs-properties-panel` for the file on screen.
 */
@Directive({ selector: 'ng-template[nxsViewerProperties]', standalone: true })
export class NxsViewerPropertiesDirective {
  readonly template = inject<TemplateRef<NxsViewerPropertiesContext>>(TemplateRef);

  static ngTemplateContextGuard(
    _directive: NxsViewerPropertiesDirective,
    _context: unknown,
  ): _context is NxsViewerPropertiesContext {
    return true;
  }
}

/**
 * A notice about the file on screen, drawn across the screen under the title bar:
 * `<ng-template nxsViewerBanner>…</ng-template>`, usually an `nxs-banner` such as "This file is
 * in the trash". The template decides when it has something to say; with nothing in it the viewer
 * draws nothing there.
 */
@Directive({ selector: 'ng-template[nxsViewerBanner]', standalone: true })
export class NxsViewerBannerDirective {
  readonly template = inject<TemplateRef<void>>(TemplateRef);
}
