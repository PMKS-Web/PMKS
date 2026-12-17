import type { VectorQuantity } from '../../model/vector-trace';

/**
 * What a reader asked to see drawn on a part, as the URL spells it.
 *
 * A joint's own path is not here: it has ridden the joint's `showCurve` flag
 * since long before this section existed. What is here is everything else the
 * Show on Drawing switches offer -- velocity, acceleration and reaction
 * vectors, and the path of a link's center of mass -- which used to last only
 * as long as the tab did, so a shared link opened with none of the arrows its
 * author had been looking at.
 */
export type ViewTrace = VectorQuantity | 'path';

/** Which kind of part an entry names. A link id can be one character, as a joint's is. */
export type ViewTracePart = 'J' | 'L';

export interface ViewTraceEntry {
  trace: ViewTrace;
  part: ViewTracePart;
  id: string;
}

const CODE: Record<ViewTrace, string> = {
  velocity: 'v',
  acceleration: 'a',
  force: 'f',
  path: 'p',
};

const TRACE_OF_CODE = new Map(
  (Object.entries(CODE) as [ViewTrace, string][]).map(([trace, code]) => [code, trace])
);

/**
 * `V` + the trace's letter + `J` or `L` + the part's id: `VvJB` is a velocity
 * vector on joint B, `VpLBC` the center-of-mass path of link BC.
 */
export function writeViewTrace(entry: ViewTraceEntry): string {
  return 'V' + CODE[entry.trace] + entry.part + entry.id;
}

/**
 * One entry read back, or nothing when it is not one this build can honor.
 *
 * A reaction belongs to a joint, and a joint's path is its flag, so a force on
 * a link or a `p` on a joint is a hand-edit rather than a spelling, and is
 * refused like any other trailing entry that does not make sense.
 */
export function readViewTrace(entry: string): ViewTraceEntry | undefined {
  if (entry.charAt(0) !== 'V') return undefined;
  const trace = TRACE_OF_CODE.get(entry.charAt(1));
  const part = entry.charAt(2);
  const id = entry.substring(3);
  if (!trace || (part !== 'J' && part !== 'L') || id === '') return undefined;
  if (trace === 'force' && part !== 'J') return undefined;
  if (trace === 'path' && part !== 'L') return undefined;
  return { trace, part, id };
}

/**
 * Every switch as the URL spells it, from the keys `MechanismService` holds
 * (`${quantity}:${id}`) and the links whose path is drawn.
 *
 * `kindOf` answers whether an id is still a joint or a link of the drawing; a
 * switch on a part that has gone is left out rather than written, so deleting a
 * part takes its arrows with it on the next save. Sorted, so the same switches
 * always write the same URL.
 */
export function writeViewTraces(
  vectorKeys: Iterable<string>,
  pathLinkIds: Iterable<string>,
  kindOf: (id: string) => ViewTracePart | undefined
): string[] {
  const entries: string[] = [];
  for (const key of vectorKeys) {
    const split = key.indexOf(':');
    const id = key.slice(split + 1);
    const part = kindOf(id);
    if (part) entries.push(writeViewTrace({ trace: key.slice(0, split) as ViewTrace, part, id }));
  }
  for (const id of pathLinkIds) {
    if (kindOf(id) === 'L') entries.push(writeViewTrace({ trace: 'path', part: 'L', id }));
  }
  return entries.sort();
}

/** A URL's entries back as the service's vector keys and the links whose path is drawn. */
export function readViewTraces(entries: string[]): {
  vectorKeys: string[];
  pathLinkIds: string[];
} {
  const vectorKeys: string[] = [];
  const pathLinkIds: string[] = [];
  for (const entry of entries) {
    const read = readViewTrace(entry);
    if (!read) continue;
    if (read.trace === 'path') pathLinkIds.push(read.id);
    else vectorKeys.push(`${read.trace}:${read.id}`);
  }
  return { vectorKeys, pathLinkIds };
}
