import { Force } from '../../app/model/force';
import { Joint } from '../../app/model/joint';
import { Link } from '../../app/model/link';
import { ActiveObjService } from '../../app/services/active-obj.service';
import { MechanismService } from '../../app/services/mechanism.service';
import { SettingsService } from '../../app/services/settings.service';
import { MechanismBuilder } from '../../app/services/transcoding/mechanism-builder';
import { StringTranscoder } from '../../app/services/transcoding/string-transcoder';
import {
  TEMPLATE_IDS,
  TEMPLATE_LINKAGES,
} from '../../app/component/MODALS/templates/template-linkages';
import {
  DEV_TEMPLATE_IDS,
  DEV_TEMPLATES,
} from '../../app/component/MODALS/templates/dev-templates';

/** Every template a reader can open, the developer ones included, beside its payload. */
export const EVERY_TEMPLATE: [string, string][] = [
  ...TEMPLATE_IDS.map((id): [string, string] => [id, TEMPLATE_LINKAGES[id]]),
  ...DEV_TEMPLATE_IDS.map((id): [string, string] => [id, DEV_TEMPLATES[id]]),
];

/**
 * A payload's editable joints, links, forces and settings as the reader rebuilds
 * them, before anything is solved. Avoids running the kinematic solver when a
 * spec only inspects the decoded drawing.
 */
export function decodeDrawing(payload: string): {
  joints: Joint[];
  links: Link[];
  forces: Force[];
  settings: SettingsService;
  objectScale: number;
} {
  const decoder = new StringTranscoder();
  decoder.decodeURL(payload);
  const settings = new SettingsService();
  const target = {
    joints: [],
    links: [],
    forces: [],
    mechanismTimeStep: 0,
  } as unknown as MechanismService;
  new MechanismBuilder(target, decoder, settings, new ActiveObjService()).build(true, false);
  return {
    joints: target.joints,
    links: target.links,
    forces: target.forces,
    settings,
    objectScale: SettingsService.objectScale,
  };
}
