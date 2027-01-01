export declare function responsePaths(
  value: unknown,
  path?: string,
  out?: Map<string, Set<string>>,
): Map<string, Set<string>>;
export declare const NULL_BY_FORMAT: ReadonlySet<string>;
export declare function shapeDifferences(
  response: unknown,
  captured: Map<string, Iterable<string>> | Record<string, string[]>,
  options?: { exact?: boolean; required?: Iterable<string>; ignore?: RegExp },
): string[];
