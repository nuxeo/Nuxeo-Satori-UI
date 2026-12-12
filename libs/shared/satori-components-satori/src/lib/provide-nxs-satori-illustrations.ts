import type { EnvironmentProviders } from '@angular/core';
import { provideSatoriIllustrations } from '@hylandsoftware/satori-ui/illustration';

/**
 * Teaches the icon registry to fetch Satori's illustrations by name, from `satori-svg/`.
 *
 * Satori's empty state draws an illustration when `nxs.primitives.emptyState` is given one
 * (`illustration="add-bookmark"`), and the registry cannot find it without this. A host also copies
 * the package's SVGs there — `@hylandsoftware/satori-illustrations`' `dist/*.svg` to `satori-svg`,
 * as the app's `angular.json` does. Without either, an illustration is not drawn and a host's
 * empty state shows its icon instead.
 *
 * Separate from `provideNxsSatoriComponents()`, which is only the registration of the component
 * IDs, so a host that never names an illustration provides nothing for them.
 */
export function provideNxsSatoriIllustrations(): EnvironmentProviders {
  return provideSatoriIllustrations();
}
