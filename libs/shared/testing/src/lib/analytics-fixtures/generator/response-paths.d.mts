export declare function responsePaths(
  value: unknown,
  path?: string,
  out?: Map<string, Set<string>>,
): Map<string, Set<string>>;
export declare function nullablePaths(request: { aggs?: object } | undefined): Set<string>;
export declare function shapeDifferences(
  response: unknown,
  captured: Map<string, Iterable<string>> | Record<string, string[]>,
  options?: {
    exact?: boolean;
    required?: Iterable<string>;
    ignore?: RegExp;
    request?: { aggs?: object };
  },
): string[];
export declare function rangeDifferences(
  buckets: unknown,
  ranges: readonly { key?: string; from?: number; to?: number }[],
): string[];
