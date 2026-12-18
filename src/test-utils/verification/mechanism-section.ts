import { Checksum } from '../../app/services/transcoding/checksum';

/**
 * The joints, links, forces and selection of a payload — everything but the
 * global-settings prefix and the trailing checksum.
 *
 * The prefix is left out on purpose: the five built-in templates predate
 * GLOBAL_UNIT and carry three enums, so re-encoding legitimately writes a
 * fourth and shifts the checksum with it. Nothing after that point is allowed
 * to move in a round trip.
 */
export function mechanismSection(payload: string): string {
  return new Checksum().strip(payload).split('.').slice(4).join('.');
}
