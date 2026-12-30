import { inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';

/** The `:uid` of the route a host is on, as a signal. Call it in an injection context. */
export function routeUid(): Signal<string> {
  return toSignal(inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('uid') ?? '')), {
    initialValue: '',
  });
}
