import { type Provider } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

function forbidden(name: string): () => never {
  return () => {
    throw new Error(
      `${name} was injected. The collection components take inputs and send events; only a route host reads the route.`,
    );
  };
}

/**
 * Test providers that make a component fail the moment it injects the router. `Router` and
 * `ActivatedRoute` are provided in root, so merely leaving `provideRouter` out would not catch it.
 */
export const NO_ROUTER_PROVIDERS: Provider[] = [
  { provide: Router, useFactory: forbidden('Router') },
  { provide: ActivatedRoute, useFactory: forbidden('ActivatedRoute') },
];
