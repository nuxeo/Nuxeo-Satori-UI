import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideTestTranslations } from '@agentic-ui/testing/i18n';

import { type NxsProcess, NxsProcessListComponent } from './process-list.component';

// Real catalogue, so the assertions read the English a person sees rather than keys.
provideTestTranslations();

describe('NxsProcessListComponent', () => {
  let fixture: ComponentFixture<NxsProcessListComponent>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLElement[] => [
    ...el().querySelectorAll<HTMLElement>('.nxs-process-list__item'),
  ];

  async function render(processes: readonly NxsProcess[]): Promise<void> {
    fixture.componentRef.setInput('processes', processes);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NxsProcessListComponent],
      providers: [provideZonelessChangeDetection()],
    });
    fixture = TestBed.createComponent(NxsProcessListComponent);
  });

  it('names each process with where it stands, in the order given', async () => {
    await render([
      { id: 'a', name: 'Serial Document Review', status: 'running' },
      { id: 'b', name: 'Parallel Document Review', status: 'done' },
      { id: 'c', name: 'Claim review', status: 'canceled' },
    ]);

    expect(rows().map((row) => row.querySelector('.nxs-process-list__name')?.textContent)).toEqual([
      'Serial Document Review',
      'Parallel Document Review',
      'Claim review',
    ]);
    expect(
      rows().map((row) => row.querySelector('.nxs-process-list__status')?.textContent?.trim()),
    ).toEqual(['In progress', 'Completed', 'Canceled']);
    expect(el().querySelector('.nxs-process-list__empty')).toBeNull();
  });

  it('reads name and status as one phrase, with a pause between them', async () => {
    await render([{ id: 'a', name: 'Serial Document Review', status: 'running' }]);
    expect(rows()[0].textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Serial Document Review, In progress',
    );
  });

  it('says so when no process is linked', async () => {
    await render([]);
    expect(rows()).toHaveLength(0);
    expect(el().querySelector('ul')).toBeNull();
    expect(el().querySelector('.nxs-process-list__empty')?.textContent).toBe(
      'No processes are linked to this file',
    );
  });
});
