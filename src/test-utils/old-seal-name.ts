import '../app/model/joint';
import { Link, RealLink } from '../app/model/link';
import { MechanismService } from '../app/services/mechanism.service';

/** Every leaf and compound at or under these roots. */
export function everyLink(roots: Link[]): Link[] {
  return roots.flatMap((link) =>
    link instanceof RealLink && link.subset.length > 0 ? [link, ...everyLink(link.subset)] : [link]
  );
}

/**
 * Put the first cylinder's seal name back the way a release before decision S9
 * wrote it: an interior name hung off the barrel's own mount, with every link
 * id rebuilt around it. Returns the demoted name.
 */
export function demoteSeal(service: MechanismService): string {
  const ram = service.sealedStructures()[0];
  const was = ram.seal.id;
  const demoted = `${ram.mountA.id}2`;
  ram.seal.id = demoted;
  for (const link of everyLink(service.links)) {
    if (!link.joints.some((joint) => joint.id === demoted)) continue;
    link.id = link.joints
      .map((joint) => joint.id)
      .sort()
      .join('');
    link.fixedLocations = link.fixedLocations.map((location) =>
      location.id === was ? { id: demoted, label: demoted } : location
    );
  }
  return demoted;
}
