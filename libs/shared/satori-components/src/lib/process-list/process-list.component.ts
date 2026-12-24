import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/** Where a process stands: still going, finished, or stopped before it finished. */
export type NxsProcessStatus = 'running' | 'done' | 'canceled';

/** One process linked to a document, as the list names it. */
export interface NxsProcess {
  readonly id: string;
  /** The process's name, already translated. */
  readonly name: string;
  readonly status: NxsProcessStatus;
}

/** Each status's label key, spelled out so the catalogue tools can see it. */
const STATUS_KEYS: Readonly<Record<NxsProcessStatus, string>> = {
  running: 'satori-components.process-list.status.running',
  done: 'satori-components.process-list.status.done',
  canceled: 'satori-components.process-list.status.canceled',
};

/**
 * The processes (Nuxeo workflows) a document takes part in, running or finished: each one's name
 * and where it stands. The Properties panel's Linked processes section.
 *
 * It only shows what it is given. Which processes count, and what they are called, is the host's.
 */
@Component({
  selector: 'nxs-process-list',
  standalone: true,
  templateUrl: './process-list.component.html',
  styleUrl: './process-list.component.scss',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-process-list' },
})
export class NxsProcessListComponent {
  /** The processes, in the order to show them. An empty list says so. */
  readonly processes = input<readonly NxsProcess[]>([]);

  protected statusKey(status: NxsProcessStatus): string {
    return STATUS_KEYS[status];
  }
}
