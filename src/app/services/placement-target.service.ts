import { Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';
import { Joint, RealJoint } from '../model/joint';
import { Link } from '../model/link';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';

@Injectable({ providedIn: 'root' })
export class PlacementTargetService {
  private readonly mechanism = inject(MechanismService);

  target(point: Coord, source?: Joint | Link, cylinder = false): RealJoint | undefined {
    const reach = 0.3 * SettingsService.objectScale;
    return this.mechanism
      .visibleJoints()
      .filter(
        (joint) =>
          joint !== source &&
          !this.mechanism.isPartInert(joint) &&
          !this.mechanism.attachRefusal(joint) &&
          !(
            // A cylinder can land on a pin of the same bar. Its preview must
            // see that pin too, including when it is too close to use (#369).
            !cylinder &&
            source instanceof RealJoint &&
            joint.links.some((link) => source.links.includes(link))
          ) &&
          // A link drawn from a link cannot end on that link's own joints.
          !(
            source instanceof Link &&
            (this.mechanism.rootLinkOwning(source) ?? source).joints.includes(joint)
          )
      )
      .map((joint) => ({ joint, distance: Math.hypot(joint.x - point.x, joint.y - point.y) }))
      .filter(({ distance }) => distance <= reach)
      .sort((a, b) => a.distance - b.distance)[0]?.joint;
  }
}
