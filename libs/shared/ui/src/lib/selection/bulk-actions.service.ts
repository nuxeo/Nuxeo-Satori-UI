import { Injectable, computed, inject } from '@angular/core';

import {
  AppExtensionsService,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';

/**
 * The actions that can be run on the selected items, from the registry, and the means to run them.
 *
 * It is the one place that knows how a selection's actions are found, gated and executed, so every
 * way of presenting them — the shell's selection bar, the header's icon buttons — shows the same
 * actions with the same rules, and a customer's manifest changes all of them at once.
 */
@Injectable({ providedIn: 'root' })
export class BulkActionsService {
  private readonly extensions = inject(AppExtensionsService);
  private readonly registry = inject(ExtensionActionRegistry);
  private readonly ruleContext = inject(ExtensionRuleContextService);

  /** The actions to offer, in order, as the `bulk-actions` slot resolves them for the selection. */
  readonly actions = computed(() =>
    this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS['bulk-actions'],
      this.ruleContext.context(),
    ),
  );

  /** `enabledRule` renders a control disabled rather than hiding it. */
  isEnabled(action: ExtensionActionDescriptor): boolean {
    return this.extensions.evaluateRule(action.enabledRule, this.ruleContext.context());
  }

  run(action: ExtensionActionDescriptor): void {
    this.registry.execute(action, this.ruleContext.context());
  }
}
