import { AnalysisPanelStateService } from './analysis-panel-state.service';
import { LinkTraceService } from './link-trace.service';
import { Injector } from '@angular/core';
import { Subject } from 'rxjs';
import { ContextMenuBuilderService, MenuHandlers } from './context-menu-builder.service';
import { VectorTraceService } from './vector-trace.service';
import { ContextMenuModel, MenuRow } from '../component/BLOCKS/context-menu/menu-model';
import { ActiveObjService } from './active-obj.service';
import { ColorService } from './color.service';
import { DragStateService } from './drag-state.service';
import { EditPermissionService } from './edit-permission.service';
import { GridUtilsService } from './grid-utils.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { MechanismDeletionService } from './mechanism-deletion.service';
import { MechanismService } from './mechanism.service';
import { NotificationService } from './notification.service';
import { AnalyticsService } from './analytics.service';
import { NumberUnitParserService } from './number-unit-parser.service';
import { SaveHistoryService } from './save-history.service';
import { SettingsService } from './settings.service';
import { SvgGridService } from './svg-grid.service';
import { SynthesisBuilderService } from './synthesis/synthesis-builder.service';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { silentNotifications } from '../../test-utils/notification-stub';
import { wireGraph } from '../../test-utils/mechanism-harness';
import { Force } from '../model/force';
import { Coord } from '../model/coord';
import { RealJoint, RevJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { MODEL_SCALE } from '../model/render-scale';
import { JOINT_TYPES } from '../model/joint-type';
import { refuseAttach, refuseGround } from '../model/joint-operation-permission';
import { MultiEditService } from './multi-edit.service';
import { JointTypeService } from './joint-type.service';
import { SplitJointService } from './split-joint.service';
import type { TutorialEditorGuide } from '../model/tutorial-editor-guide';
import { SelectionBatchService } from './selection-batch.service';

/**
 * What the right-click menu offers, and what it says when it cannot.
 *
 * The claim being tested is not "these rows exist" but "the menu says what the
 * model says". Every refusal below is written somewhere else — in
 * `describeActuator`, in `canToggleWeld`, in `deleteLink`'s orphan rule — and
 * the menu is only allowed to quote them. So the assertions check the reason
 * as well as the graying: a row grayed for the wrong reason is a row that will
 * send a student to fix the wrong thing.
 */

const S = MODEL_SCALE;

/** The shortcut registry, minus the window listener a spec has no use for. */
const keysStub = {
  keysFor: (id: string) => (id === 'edit.lock' ? 'K' : id === 'edit.delete' ? 'Delete' : ''),
  tip: (name: string) => name,
};

const noHandlers: MenuHandlers = {
  attachLink: () => {},
  attachCylinder: () => {},
  attachTracerPoint: () => {},
  attachForce: () => {},
  backgroundImage: () => {},
  deletePosition: () => {},
  deleteAllPositions: () => {},
  duplicateSelected: () => {},
  deleteSelected: () => {},
};

function createBuilderHarness() {
  if (!ColorService.instance) new ColorService();
  const injector = Injector.create({
    providers: [
      { provide: LinkTraceService, deps: [] },
      { provide: AnalysisPanelStateService, deps: [] },
      { provide: SettingsService, deps: [] },
      { provide: NumberUnitParserService, deps: [] },
      { provide: ActiveObjService, deps: [] },
      { provide: DragStateService, deps: [] },
      { provide: SelectedTabService, deps: [] },
      { provide: NotificationService, useFactory: silentNotifications, deps: [] },
      { provide: AnalyticsService, deps: [] },
      {
        provide: SaveHistoryService,
        useValue: {
          save: () => {},
          currentEntry: () => undefined,
          saved: new Subject<void>(),
          restored: new Subject<void>(),
        },
      },
      { provide: SynthesisBuilderService, deps: [] },
      { provide: SvgGridService, deps: [] },
      { provide: GridUtilsService, deps: [] },
      { provide: EditPermissionService, deps: [] },
      { provide: MechanismService, deps: [] },
      { provide: KeyboardShortcutsService, useValue: keysStub },
      { provide: ContextMenuBuilderService, deps: [] },
      { provide: VectorTraceService, deps: [] },
      { provide: SelectionBatchService, deps: [MechanismService] },
      { provide: MultiEditService, deps: [] },
      { provide: JointTypeService, deps: [] },
      { provide: SplitJointService, deps: [] },
      { provide: MechanismDeletionService, deps: [] },
    ],
  });
  return {
    builder: injector.get(ContextMenuBuilderService),
    mechanism: injector.get(MechanismService),
    tabs: injector.get(SelectedTabService),
    synthesis: injector.get(SynthesisBuilderService),
    active: injector.get(ActiveObjService),
    // For the checks that assert the gates agree with each other rather than
    // asserting one of them twice.
    grid: injector.get(GridUtilsService),
    permission: injector.get(EditPermissionService),
  };
}

/** A crank-rocker: ground O, crank OA, coupler ACT with a tracer, rocker CD. */
function fourBar(mechanism: MechanismService) {
  const o = new RevJoint('O', 0, 0, false, true);
  const a = new RevJoint('A', 0, 2 * S);
  const c = new RevJoint('C', 3 * S, 2 * S);
  const d = new RevJoint('D', 3 * S, 0, false, true);
  const t = new RevJoint('T', 2 * S, 3 * S);
  const crank = new RealLink('OA', [o, a], 1, 1);
  const coupler = new RealLink('ACT', [a, c, t], 1, 1);
  const rocker = new RealLink('CD', [c, d], 1, 1);
  mechanism.joints = [o, a, c, d, t];
  mechanism.links = [crank, coupler, rocker];
  mechanism.forces = [];
  wireGraph(mechanism);
  return { o, a, c, d, t, crank, coupler, rocker };
}

function rows(model: ContextMenuModel): MenuRow[] {
  return model.groups.flatMap((group) => group.rows);
}

function row(model: ContextMenuModel, label: string): MenuRow | undefined {
  return rows(model).find((one) => one.label === label);
}

function labels(model: ContextMenuModel): string[] {
  return rows(model).map((one) => one.label);
}

describe('the right-click menu', () => {
  let harness: ReturnType<typeof createBuilderHarness>;

  beforeEach(() => {
    harness = createBuilderHarness();
    harness.tabs.setTab(TabID.EDIT);
  });

  describe('multi-selection target', () => {
    it('preserves group scope and offers count-aware atomic actions', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.o);
      harness.active.togglePartSelection(parts.a);
      const duplicateSelected = vi.fn();
      const deleteSelected = vi.fn();
      const model = harness.builder.build(parts.a, {
        ...noHandlers,
        duplicateSelected,
        deleteSelected,
      });

      expect(model.header?.title).toBe('2 selected objects');
      expect(labels(model)).toContain('Duplicate Selected (2)');
      expect(labels(model)).toContain('Delete Selected (2)');
      row(model, 'Duplicate Selected (2)')!.action();
      row(model, 'Delete Selected (2)')!.action();
      expect(duplicateSelected).toHaveBeenCalledTimes(1);
      expect(deleteSelected).toHaveBeenCalledTimes(1);
    });

    it('offers Delete Selected on a locked selection', () => {
      // A Lock is about position. Graying the group's delete taught a second
      // meaning the mark does not have.
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      harness.mechanism.updateMechanism(false);
      harness.active.replacePartSelection(parts.o);
      harness.active.togglePartSelection(parts.a);

      const model = harness.builder.build(parts.a, noHandlers);

      expect(row(model, 'Delete Selected (2)')!.refusal).toBeUndefined();
    });

    it('carries the joint switches, and says Mixed when the group disagrees', () => {
      // The same switches the one-joint menu carries, in the same words: a
      // reader who has learned where Grounded is should not learn again because
      // they selected two joints.
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.o);
      harness.active.togglePartSelection(parts.a);

      const model = harness.builder.build(parts.a, noHandlers);
      expect(labels(model)).toEqual(expect.arrayContaining(['Grounded', 'Trace Path']));
      expect(model.header?.lock).toBeDefined();
      // What the joints *are* is the choice at the top of the card, as it is on
      // one joint, rather than two rows down in State.
      expect(model.choice?.label).toBe('Joint Type');
      expect(model.choice?.options.map((one) => one.label)).toEqual([
        'Revolute',
        'Prismatic',
        'Pin-in-slot',
        'Welded',
      ]);
      // O is ground and A is not, so there is no one state to show.
      expect(row(model, 'Grounded')!.checked).toBe(false);
      expect(row(model, 'Grounded')!.hint).toBe('Mixed');
      // And no length or angle rows: those belong to bars.
      expect(labels(model)).not.toContain('Fixed Length');
    });

    it('names Driven Input and grays it, because a machine has one', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.a);
      harness.active.togglePartSelection(parts.c);

      const model = harness.builder.build(parts.a, noHandlers);
      const driven = row(model, 'Driven Input')!;
      // Present, so a reader who learned the one-joint menu finds it, and
      // grayed with the reason rather than silently absent.
      expect(driven.refusal?.short).toBe('one input per mechanism');
    });

    it('grays a group type for the reason one joint would have been grayed for', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.a);
      harness.active.togglePartSelection(parts.t);

      const model = harness.builder.build(parts.a, noHandlers);
      const welded = model.choice!.options.find((one) => one.label === 'Welded')!;
      // T is a tracer on one link, so there is nothing at it to fuse -- and
      // the sentence is the one the refusal model writes, naming the joint.
      expect(welded.refusal?.long).toContain('T cannot become Welded');
      expect(welded.refusal?.long).toContain(harness.grid.weldRefusal(parts.t)!.long);
    });

    it('carries the two held values for a selection of bars, and nothing else', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.crank);
      harness.active.togglePartSelection(parts.rocker);

      const model = harness.builder.build(parts.crank, noHandlers);
      expect(labels(model)).toEqual(expect.arrayContaining(['Fixed Length', 'Fixed Angle']));
      expect(labels(model)).not.toContain('Grounded');
      expect(row(model, 'Fixed Length')!.refusal).toBeUndefined();

      row(model, 'Fixed Length')!.action();
      expect([parts.crank.hold, parts.rocker.hold]).toEqual(['length', 'length']);
    });

    it('and refuses them on a body of three joints, which has neither', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.crank);
      harness.active.togglePartSelection(parts.coupler);

      const model = harness.builder.build(parts.crank, noHandlers);
      expect(row(model, 'Fixed Length')!.refusal?.short).toBe('two-joint links only');
    });
  });

  it('allows the first link on an orphan grounded input joint', () => {
    const joint = new RevJoint('A', 0, 0, true, true);
    harness.mechanism.joints = [joint];
    harness.mechanism.updateMechanism();
    expect(row(harness.builder.build(joint, noHandlers), 'Link')!.disabled).toBe(false);
  });

  it('refuses new links and cylinders in both analysis modes, including bare grid', () => {
    const parts = fourBar(harness.mechanism);
    for (const mode of [TabID.ANALYZE, TabID.FORCE]) {
      harness.tabs.setTab(mode);
      for (const target of ['Grid', parts.t, parts.coupler]) {
        const model = harness.builder.build(target, noHandlers);
        expect(row(model, 'Link')!.refusal?.short).toBe('Edit mode only');
        expect(row(model, 'Cylinder')!.refusal?.short).toBe('Edit mode only');
      }
    }
  });

  describe('the ladder', () => {
    it('runs Attach, State, grouped Traces, then the destructive footer', () => {
      const parts = fourBar(harness.mechanism);
      const model = harness.builder.build(parts.a, noHandlers);
      expect(model.groups.filter((group) => group.rows.length).map((group) => group.label)).toEqual(
        ['Attach', 'State', 'Traces', 'Actions']
      );
    });

    it('puts Split Joint above the delete actions with its link count', () => {
      const parts = fourBar(harness.mechanism);
      const split = row(harness.builder.build(parts.a, noHandlers), 'Split Joint')!;
      expect(split.hint).toBe('2 links');
      expect(split.disabled).toBe(false);
      const labels = rows(harness.builder.build(parts.a, noHandlers)).map((one) => one.label);
      expect(labels.indexOf('Split Joint')).toBeLessThan(labels.indexOf('Delete Entire Mechanism'));
    });

    it('groups every trace directly below State', () => {
      const parts = fourBar(harness.mechanism);
      const labels = rows(harness.builder.build(parts.a, noHandlers)).map((r) => r.label);
      expect(
        labels.slice(labels.indexOf('Driven Input') + 1, labels.indexOf('Driven Input') + 5)
      ).toEqual(['Trace Path', 'Velocity Vectors', 'Acceleration Vectors', 'Force Vectors']);
    });

    it('puts Delete last, whatever else the menu holds', () => {
      const parts = fourBar(harness.mechanism);
      for (const target of [parts.a, parts.t, parts.crank, parts.coupler]) {
        const all = rows(harness.builder.build(target, noHandlers));
        expect(all[all.length - 1].destructive).toBe(true);
        // The footer is the part's own deletion and then the machine's, and
        // nothing destructive appears above it.
        const destructive = all.filter((one) => one.destructive);
        expect(destructive.length).toBe(2);
        expect(all.slice(-2)).toEqual(destructive);
        expect(destructive[1].label.startsWith('Delete Entire Mechanism')).toBe(true);
      }
    });

    it('names the target rather than leaving the reader to guess', () => {
      const parts = fourBar(harness.mechanism);
      const model = harness.builder.build(parts.a, noHandlers);
      expect(model.header?.title).toBe('Joint A');
      expect(model.header?.subtitle).toBe('Pin · Links OA, ACT');
    });

    it('writes states as states, not as verbs that rewrite themselves', () => {
      const parts = fourBar(harness.mechanism);
      const model = harness.builder.build(parts.o, noHandlers);
      expect(labels(model)).toContain('Grounded');
      expect(labels(model)).not.toContain('Remove Ground');
      expect(row(model, 'Grounded')!.checked).toBe(true);
      expect(row(model, 'Grounded')!.kind).toBe('toggle');
    });
  });

  describe('refusals come from the model', () => {
    it('grays the input on a joint where three bodies meet, and says so', () => {
      const parts = fourBar(harness.mechanism);
      // A fourth body at A: three links now meet there.
      const extra = new RevJoint('X', -2 * S, 2 * S);
      const spur = new RealLink('AX', [parts.a, extra], 1, 1);
      harness.mechanism.joints.push(extra);
      harness.mechanism.links.push(spur);
      wireGraph(harness.mechanism);

      const driven = row(harness.builder.build(parts.a, noHandlers), 'Driven Input')!;
      expect(driven.disabled).toBe(true);
      expect(driven.refusal!.short).toBe('more than 2 meet');
      expect(driven.refusal!.long).toContain("can't tell which pair to move");
    });

    it('grays the weld on a joint with nothing to fuse', () => {
      const parts = fourBar(harness.mechanism);
      const model = harness.builder.build(parts.t, noHandlers);
      const welded = model.choice!.options.find((one) => one.label === 'Welded')!;
      expect(welded.refusal!.short).toBe('needs 2 links');
    });

    it('leaves both directions of a mutually exclusive pair usable', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.input = true;
      const model = harness.builder.build(parts.a, noHandlers);
      // Welded grays on a driven joint...
      expect(model.choice!.options.find((one) => one.label === 'Welded')!.refusal!.short).toBe(
        'it is an input'
      );
      // ...and the switch that resolves it stays live.
      expect(row(model, 'Driven Input')!.disabled).toBe(false);
      expect(row(model, 'Driven Input')!.checked).toBe(true);
    });

    it('will not anchor a load where two links share the pin', () => {
      const parts = fourBar(harness.mechanism);
      expect(row(harness.builder.build(parts.a, noHandlers), 'Force')!.refusal!.short).toBe(
        '2 links share it'
      );
      // And offers it where the answer is unambiguous.
      expect(row(harness.builder.build(parts.t, noHandlers), 'Force')!.disabled).toBe(false);
    });

    it('grays a disc on a link with no fixed pin to sweep about', () => {
      const parts = fourBar(harness.mechanism);
      const disc = row(harness.builder.build(parts.coupler, noHandlers), 'Drawn as a Disc')!;
      expect(disc.refusal!.short).toBe('needs a fixed pin');
      // The crank turns about a grounded pin, so it may be drawn as one.
      expect(row(harness.builder.build(parts.crank, noHandlers), 'Drawn as a Disc')!.disabled).toBe(
        false
      );
    });
  });

  describe('locks', () => {
    it('leaves a locked part its delete row', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      const model = harness.builder.build(parts.a, noHandlers);
      expect(model.header?.lock?.locked).toBe(true);
      const remove = rows(model).find((one) => one.destructive)!;
      expect(remove.refusal).toBeUndefined();
      // Its own switch stays live: one click here frees it.
      expect(model.header?.lock?.refusal).toBeUndefined();
    });

    it('lets a link deletion sweep up a locked joint', () => {
      // O is on the crank alone, so deleting the crank orphans it. That used
      // to refuse the whole deletion -- a lock reaching through a cascade to
      // stop an edit about something else.
      const parts = fourBar(harness.mechanism);
      parts.o.locked = true;
      harness.mechanism.activeObjService.updateSelectedObj(parts.crank);
      harness.mechanism.deleteLink();
      expect(harness.mechanism.links.some((one) => one.id === 'OA')).toBe(false);
      expect(harness.mechanism.joints.some((one) => one.id === 'O')).toBe(false);
    });

    it('still attaches a link, a tracer, a cylinder and a force to a locked link', () => {
      // A lock holds the link where it is; a new part built onto it moves
      // nothing that is held.
      const parts = fourBar(harness.mechanism);
      parts.o.locked = true;
      parts.a.locked = true;
      const model = harness.builder.build(parts.crank, noHandlers);
      for (const label of ['Link', 'Cylinder', 'Tracer Point', 'Force']) {
        expect(row(model, label)!.refusal, label).toBeUndefined();
      }
    });

    it('attaches to a locked joint too, for the same reason again', () => {
      // The joint keeps its coordinate and the new part is drawn out from it,
      // so nothing a lock holds moves. Graying these made the mark mean
      // "nothing may touch this", which is not what a padlock claims.
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      const model = harness.builder.build(parts.a, noHandlers);
      expect(row(model, 'Link')!.refusal).toBeUndefined();
      expect(row(model, 'Cylinder')!.refusal).toBeUndefined();
    });

    it('counts what Lock All and Unlock All would touch', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      const model = harness.builder.build('grid', noHandlers);
      expect(row(model, 'Lock All')!.hint).toBe('4 open');
      expect(row(model, 'Unlock All')!.hint).toBe('1 locked');
      // The pair never both gray at once, so there is always a way out.
      expect(row(model, 'Lock All')!.disabled).toBe(false);
      expect(row(model, 'Unlock All')!.disabled).toBe(false);
    });
  });

  describe('duplicating a link', () => {
    it('copies a link of any shape, set down beside the original', () => {
      const parts = fourBar(harness.mechanism);
      const before = harness.mechanism.links.length;
      // Three joints, not two: the first cut of this quietly did nothing here,
      // which is exactly what "Duplicate does nothing" looked like.
      harness.mechanism.duplicateLink(parts.coupler);
      expect(harness.mechanism.links.length).toBe(before + 1);
      const copy = harness.mechanism.links[harness.mechanism.links.length - 1];
      expect(copy.joints.length).toBe(3);
      // Beside it, not on it: a copy that lands under the original reads as
      // nothing having happened.
      const moved = copy.joints[0];
      const from = parts.coupler.joints[0];
      expect(Math.hypot(moved.x - from.x, moved.y - from.y)).toBeGreaterThan(0.5 * S);
      // And free-standing: it shares no joint with what it was copied from.
      const shared = copy.joints.filter((one) =>
        parts.coupler.joints.some((other) => other.id === one.id)
      );
      expect(shared.length).toBe(0);
    });

    it('copies the body, including what makes those numbers custom', () => {
      const parts = fourBar(harness.mechanism);
      parts.crank.mass = 7;
      parts.crank.massMoI = 123.456;
      parts.crank.moiIsCustom = true;
      parts.crank.placeCustomCoM({ x: parts.crank.CoM.x + 37, y: parts.crank.CoM.y - 21 });

      harness.mechanism.duplicateLink(parts.crank);
      const copy = harness.mechanism.links[harness.mechanism.links.length - 1] as RealLink;
      expect(copy.mass).toBe(7);
      expect(copy.massMoI).toBe(123.456);
      // The flags, not just the values: without them the next rebuild treats
      // the copy as an ordinary body and computes both back over.
      expect(copy.moiIsCustom).toBe(true);
      expect(copy.comIsCustom).toBe(true);
      // And the offsets are held against joint letters, which have to be the
      // copy's own or the point rides a bar it is not on.
      expect(copy.comOffset?.frame).toEqual(
        copy.joints.map((joint) => joint.id) as [string, string]
      );
    });

    it('grays the row on a welded compound rather than doing nothing', () => {
      const parts = fourBar(harness.mechanism);
      // A compound: several links and the welds between them.
      (parts.coupler as RealLink).subset = [parts.crank, parts.rocker];
      const duplicate = row(harness.builder.build(parts.coupler, noHandlers), 'Duplicate Link')!;
      expect(duplicate.disabled).toBe(true);
      expect(duplicate.refusal!.short).toBe('welded compound');
    });
  });

  describe('cascades are named, not confirmed', () => {
    it('counts the joints deleting a link would sweep up', () => {
      const parts = fourBar(harness.mechanism);
      const remove = rows(harness.builder.build(parts.crank, noHandlers)).find(
        (one) => one.destructive
      )!;
      // O is on the crank alone and goes with it; A is on two links and stays.
      expect(remove.label).toBe('Delete Link');
      expect(remove.detail).toBe('Also removes Joint O');
    });

    it('names the links deleting a joint would take with it', () => {
      const parts = fourBar(harness.mechanism);
      const remove = rows(harness.builder.build(parts.a, noHandlers)).find(
        (one) => one.destructive
      )!;
      // The crank is left with one end; the three-joint coupler survives.
      expect(remove.label).toBe('Delete Joint');
      expect(remove.detail).toBe('Also removes Link OA');
    });

    it('says plain Delete Joint when nothing else goes with it', () => {
      const parts = fourBar(harness.mechanism);
      const remove = rows(harness.builder.build(parts.c, noHandlers)).find(
        (one) => one.destructive
      )!;
      expect(remove.label).toBe('Delete Joint');
      expect(remove.detail).toBe('Also removes Link CD');
      expect(
        rows(harness.builder.build(parts.t, noHandlers)).find((one) => one.destructive)!.label
      ).toBe('Delete Joint');
    });

    it('counts the joints the whole-mechanism delete would take, on a joint or a link', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      for (const target of [parts.a, parts.coupler]) {
        const machine = row(harness.builder.build(target, noHandlers), 'Delete Entire Mechanism')!;
        expect(machine.destructive).toBe(true);
        expect(machine.hint).toBe('5 joints');
        expect(machine.disabled).toBe(false);
      }
    });

    it('will not offer to delete a machine a loose part is in no part of', () => {
      const parts = fourBar(harness.mechanism);
      // Nothing partitioned, so no part belongs to a machine — the state a
      // bar dropped on the grid on its own is in.
      const machine = row(harness.builder.build(parts.a, noHandlers), 'Delete Entire Mechanism')!;
      expect(machine.refusal!.short).toBe('not in a mechanism');
    });

    it('takes the whole machine when the row is used', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      row(harness.builder.build(parts.crank, noHandlers), 'Delete Entire Mechanism')!.action();
      expect(harness.mechanism.joints.length).toBe(0);
      expect(harness.mechanism.links.length).toBe(0);
    });
  });

  describe('words the reader has to live with', () => {
    it('never writes a state as a verb that flips', () => {
      const parts = fourBar(harness.mechanism);
      for (const target of [parts.a, parts.o, parts.crank]) {
        for (const one of rows(harness.builder.build(target, noHandlers))) {
          expect(one.label).not.toMatch(/^(Add|Remove|Make|Un)[A-Z ]/);
        }
      }
    });
  });

  describe('what the row promises, the model does', () => {
    it('deletes a locked part, whichever surface asks', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      harness.mechanism.activeObjService.updateSelectedObj(parts.a);
      harness.mechanism.deleteJoint();
      // The menu offers the row; the Delete key and the panel button reach the
      // same joint, and all three go through the one service method.
      expect(harness.mechanism.joints.some((one) => one.id === 'A')).toBe(false);
    });

    it('names the sub-link a welded compound would lose', () => {
      const parts = fourBar(harness.mechanism);
      // A compound of the crank and the coupler, as welding A makes.
      const compound = parts.coupler;
      compound.subset = [parts.crank, parts.coupler];
      parts.o.links = [compound];
      // The compound has four joints, so asking only its own count says
      // nothing is doomed -- while the two-joint leaf inside it is.
      const doomed = harness.mechanism.linksRemovedByDeleting(parts.o).map((one) => one.id);
      expect(doomed).toContain('OA');
    });
  });

  describe('modes', () => {
    it('offers identical joint, link and grid rows in Edit and both analysis modes', () => {
      const parts = fourBar(harness.mechanism);
      for (const part of [parts.a, parts.coupler, 'grid']) {
        harness.tabs.setTab(TabID.EDIT);
        const edit = labels(harness.builder.build(part, noHandlers));
        for (const mode of [TabID.ANALYZE, TabID.FORCE]) {
          harness.tabs.setTab(mode);
          expect(labels(harness.builder.build(part, noHandlers))).toEqual(edit);
        }
      }
    });

    it('offers every joint vector in all three drawing modes', () => {
      const parts = fourBar(harness.mechanism);
      for (const mode of [TabID.EDIT, TabID.ANALYZE, TabID.FORCE]) {
        harness.tabs.setTab(mode);
        expect(
          labels(harness.builder.build(parts.a, noHandlers)).filter((one) =>
            one.endsWith('Vectors')
          )
        ).toEqual(['Velocity Vectors', 'Acceleration Vectors', 'Force Vectors']);
      }
    });

    it('offers a link the two rates at its CoM in either mode, and no force of its own', () => {
      const parts = fourBar(harness.mechanism);
      const rates = ['Velocity Vectors', 'Acceleration Vectors'];
      const vectorRows = () =>
        labels(harness.builder.build(parts.coupler, noHandlers)).filter((one) =>
          one.endsWith('Vectors')
        );
      harness.tabs.setTab(TabID.ANALYZE);
      expect(vectorRows()).toEqual(rates);
      // A reaction is carried at a joint, so the row is absent rather than
      // grayed — a fact about the kind of part, not about this drawing.
      harness.tabs.setTab(TabID.FORCE);
      expect(vectorRows()).toEqual(rates);
    });

    it('grays a vector on a machine that does not solve, with its own reason', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      harness.tabs.setTab(TabID.ANALYZE);
      // No input, so nothing has a cycle to take a velocity from — and the
      // reason is the readiness list's, not one written here.
      const velocity = row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!;
      expect(velocity.disabled).toBe(!harness.mechanism.isPartSimulatable(parts.a));
      expect(velocity.refusal?.short).toBe('not ready');
    });

    it('keeps the switch it was given', () => {
      const parts = fourBar(harness.mechanism);
      harness.tabs.setTab(TabID.ANALYZE);
      row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!.action();
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'velocity')).toBe(true);
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'acceleration')).toBe(false);
      expect(row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!.checked).toBe(
        true
      );
      row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!.action();
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'velocity')).toBe(false);
    });

    it('crosses into analysis from Edit, and the canvas has nowhere to cross to', () => {
      fourBar(harness.mechanism);
      expect(harness.builder.build('grid', noHandlers).header?.crossing).toBeUndefined();
    });

    it('names the crossing and leaves its key to be drawn as a key cap', () => {
      const parts = fourBar(harness.mechanism);
      const crossing = harness.builder.build(parts.a, noHandlers).header?.crossing;
      expect(crossing?.label).toBe('Kinematic Analysis');
      expect(crossing?.shortcut).toBe('mode.kinematic');
    });

    it('will not offer analysis of a part that is in no mechanism', () => {
      const parts = fourBar(harness.mechanism);
      // Nothing has been partitioned, so no part belongs to a machine yet —
      // which is exactly the state a loose bar dropped on the grid is in.
      const crossing = harness.builder.build(parts.a, noHandlers).header?.crossing;
      expect(crossing?.refusal?.short).toBe('not in a mechanism');
    });

    it('asks the part which machine it is in, not the drawing', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      const inside = harness.builder.build(parts.a, noHandlers).header?.crossing;
      const readiness = harness.mechanism.readinessOfPart(parts.a);
      // Whatever this machine's state is, the crossing agrees with it rather
      // than with whether *something* on the grid can be analyzed.
      expect(!!inside?.refusal).toBe(!harness.mechanism.isPartSimulatable(parts.a));
      if (inside?.refusal) {
        expect(readiness).toBeDefined();
        expect(inside.refusal.short).toBe('not ready');
      }
    });

    it('offers Edit as a recovery route during guided construction', () => {
      const { a } = fourBar(harness.mechanism);
      const handlers = {
        ...noHandlers,
        tutorialGuide: () => ({ action: 'input' as const, joints: [a] }),
      };
      harness.tabs.setTab(TabID.ANALYZE);
      const back = harness.builder.build(a, handlers).header?.crossing;
      expect(back?.label).toBe('Edit');
      expect(back?.refusal).toBeUndefined();
      back?.action();
      expect(harness.tabs.getCurrentTab()).toBe(TabID.EDIT);
      expect(harness.builder.build(a, handlers).header?.crossing?.refusal).toBeDefined();
    });

    it('offers nothing but the positions in Synthesis', () => {
      fourBar(harness.mechanism);
      harness.tabs.setTab(TabID.SYNTHESIZE);
      expect(rows(harness.builder.build('grid', noHandlers)).length).toBe(0);
    });
  });

  it('deletes only a tracer point in an analysis mode, and guards a stale menu after seeking', () => {
    // docs/editing-rules.md: a tracer point is an annotation, so an analysis
    // mode deletes it at the start; any other joint is structure, and Edit's.
    const parts = fourBar(harness.mechanism);
    harness.tabs.setTab(TabID.ANALYZE);
    harness.active.updateSelectedObj(parts.a);
    const pivot = rows(harness.builder.build(parts.a, noHandlers)).find((r) =>
      r.label.startsWith('Delete Joint')
    )!;
    expect(pivot.disabled).toBe(true);
    expect(pivot.refusal!.short).toBe('Edit mode only');
    pivot.action();
    expect(harness.mechanism.joints).toContain(parts.a);

    harness.active.updateSelectedObj(parts.t);
    const tracer = rows(harness.builder.build(parts.t, noHandlers)).find((r) =>
      r.label.startsWith('Delete Joint')
    )!;
    expect(tracer.disabled).toBe(false);
    harness.mechanism.mechanismTimeStep = 12;
    tracer.action();
    expect(harness.mechanism.joints).toContain(parts.t);
    harness.mechanism.mechanismTimeStep = 0;
    tracer.action();
    expect(harness.mechanism.joints).not.toContain(parts.t);
  });

  it('offers an analysis mode only drags, tracer points, forces, loads and traces', () => {
    const parts = fourBar(harness.mechanism);
    harness.tabs.setTab(TabID.ANALYZE);
    const force = new Force('F1', parts.crank, new Coord(0, S), new Coord(S, S));
    harness.mechanism.forces = [force];
    const joint = harness.builder.build(parts.c, noHandlers);
    expect(row(joint, 'Trace Path')!.disabled).toBe(false);
    expect(row(joint, 'Grounded')!.refusal!.short).toBe('Edit mode only');
    expect(joint.header?.lock?.refusal!.short).toBe('Edit mode only');
    expect(
      joint.choice!.options.every((option, i) => i === joint.choice!.chosen || option.refusal)
    ).toBe(true);
    const body = harness.builder.build(parts.crank, noHandlers);
    expect(row(body, 'Tracer Point')!.disabled).toBe(false);
    expect(row(body, 'Force')!.disabled).toBe(false);
    for (const label of ['Drawn as a Disc', 'Fixed Length', 'Fixed Angle']) {
      expect(row(body, label)!.disabled).toBe(true);
    }
    expect(body.header?.lock?.refusal).toBeDefined();
    expect(rows(body).find((r) => r.label.startsWith('Duplicate Link'))!.disabled).toBe(true);
    const load = harness.builder.build(force, noHandlers);
    expect(row(load, 'Delete Force')!.disabled).toBe(false);
    // The load is what Force Analysis asks about; the frame is a direction.
    expect(row(load, 'Flip Force')!.disabled).toBe(false);
    expect(row(load, 'Grid Frame')!.disabled).toBe(true);
  });

  it('keeps a locked force direction fixed while allowing its frame switch', () => {
    const parts = fourBar(harness.mechanism);
    const force = new Force('F1', parts.crank, new Coord(0, S), new Coord(S, S));
    force.locked = true;
    harness.mechanism.forces = [force];
    harness.active.updateSelectedObj(force);
    const model = harness.builder.build(force, noHandlers);
    expect(row(model, 'Flip Force')!.disabled).toBe(true);
    expect(row(model, 'Grid Frame')!.disabled).toBe(false);
    const before = force.angleRad;
    row(model, 'Flip Force')!.action();
    expect(force.angleRad).toBe(before);
  });

  it('gives the panel the attachment rows’ exact refusal at every pose', () => {
    const parts = fourBar(harness.mechanism);
    for (const compound of [false, true]) {
      parts.coupler.subset = compound ? [parts.crank, parts.rocker] : [];
      parts.coupler.lastSelectedSublink = null;
      for (const step of [0, 12]) {
        harness.mechanism.mechanismTimeStep = step;
        for (const playing of [false, true]) {
          harness.mechanism.isPlaying = playing;
          const panel = harness.permission.linkAttachmentRefusal(parts.coupler);
          const createPanel = harness.permission.linkAttachmentRefusal(parts.coupler, 'create');
          const menu = harness.builder.build(parts.coupler, noHandlers);
          for (const label of ['Link', 'Cylinder']) {
            expect(row(menu, label)!.refusal?.long).toBe(createPanel?.long);
            expect(row(menu, label)!.disabled).toBe(!!createPanel);
          }
          for (const label of ['Tracer Point', 'Force']) {
            expect(row(menu, label)!.refusal?.long).toBe(panel?.long);
            expect(row(menu, label)!.disabled).toBe(!!panel);
          }
        }
      }
    }
  });

  describe('away from the start pose', () => {
    it('grays structure and annotations at a paused pose and keeps safe rows and traces', () => {
      // docs/editing-rules.md, the Edit mid-cycle column.
      const parts = fourBar(harness.mechanism);
      harness.mechanism.mechanismTimeStep = 12;
      const paused = harness.builder.build(parts.t, noHandlers);
      expect(row(paused, 'Grounded')!.refusal!.short).toBe('return to start');
      expect(row(paused, 'Trace Path')!.disabled).toBe(false);
      expect(paused.header?.lock?.refusal).toBeUndefined();
      // Even a tracer point: an annotation waits for the start.
      expect(rows(paused).find((r) => r.label.startsWith('Delete Joint'))!.disabled).toBe(true);
      const body = harness.builder.build(parts.crank, noHandlers);
      for (const label of ['Tracer Point', 'Force']) {
        expect(row(body, label)!.refusal!.short).toBe('return to start');
      }
      for (const label of ['Drawn as a Disc', 'Fixed Length', 'Fixed Angle']) {
        expect(row(body, label)!.disabled).toBe(false);
      }
      expect(body.header?.lock?.refusal).toBeUndefined();
      expect(row(body, 'Link')!.disabled).toBe(true);
      expect(rows(body).find((r) => r.label.startsWith('Delete Link'))!.disabled).toBe(true);

      // A trace is a view of the mechanism, not a change to it -- so parking
      // mid-cycle, which is exactly when a reader wants one, leaves it live.
      expect(row(paused, 'Trace Path')!.refusal).toBeUndefined();

      harness.mechanism.isPlaying = true;
      const running = harness.builder.build(parts.t, noHandlers);
      expect(row(running, 'Grounded')!.refusal!.short).toBe('animation running');
      // Including the trace, while it runs. `showCurve` is serialized, and
      // undo is blocked here -- so a toggle made now could not be taken back.
      expect(row(running, 'Trace Path')!.refusal!.short).toBe('animation running');
      harness.mechanism.isPlaying = false;
    });

    /** A driven crank-rocker lettered from `from`, appended at `offset`. */
    function crankRocker(mechanism: MechanismService, from: string, offset: number) {
      const letter = (n: number) => String.fromCharCode(from.charCodeAt(0) + n);
      const at: [number, number][] = [
        [offset, 0],
        [offset, S],
        [offset + 3 * S, 2 * S],
        [offset + 4 * S, 0],
      ];
      const joints = at.map(([x, y], i) => new RevJoint(letter(i), x, y));
      joints[0].ground = true;
      joints[3].ground = true;
      joints[0].input = true;
      const links = [0, 1, 2].map(
        (i) => new RealLink(joints[i].id + joints[i + 1].id, [joints[i], joints[i + 1]], 1, 1)
      );
      mechanism.joints.push(...joints);
      mechanism.links.push(...links);
      return { joints, links };
    }

    it('agrees with every other gate when an unsynced machine is parked off zero', () => {
      // Scrubbing a non-master row leaves the shared clock at zero. Before the
      // permission model this menu read that clock and offered live rows while
      // undo -- gated on isAnimating() -- refused. They now give one answer,
      // whatever that answer is; the point of the check is the agreement, not
      // which way it falls.
      const first = crankRocker(harness.mechanism, 'A', 0);
      crankRocker(harness.mechanism, 'E', 10 * S);
      wireGraph(harness.mechanism);
      harness.mechanism.updateMechanism();
      expect(harness.mechanism.mechanisms.map((m) => m.isMechanismValid())).toEqual([true, true]);

      harness.mechanism.setSyncMechanisms(false);
      const other = harness.mechanism.masterMechanismIndex() === 0 ? 1 : 0;
      harness.mechanism.seekMechanism(other, harness.mechanism.mechanisms[other].cyclePeriod / 3);
      expect(harness.mechanism.isPlaying).toBe(false);
      expect(harness.mechanism.mechanismTimeStep).toBe(0);

      const model = harness.builder.build(first.joints[1], noHandlers);
      // Every machine must be at its start for menu mutations. Undo has its
      // own pose-preserving restore path, so remains available.
      expect(row(model, 'Grounded')!.refusal!.short).toBe('a mechanism is mid-cycle');
      expect(harness.grid.canRestoreHistory()).toBe(true);
      expect(row(model, 'Trace Path')!.disabled).toBe(false);

      // And while it runs, both refuse, with the words that name the machine
      // rather than the shared clock the reader can see reading zero.
      harness.mechanism.isPlaying = true;
      const running = harness.builder.build(first.joints[1], noHandlers);
      expect(running.groups.flatMap((g) => g.rows).some((r) => r.refusal)).toBe(true);
      expect(harness.grid.canRestoreHistory()).toBe(false);
      harness.mechanism.isPlaying = false;
    });
  });
});

/**
 * Fixed Length and Fixed Angle: a bar's two holds, in the State group.
 *
 * The rows carry the value they would hold, so what is held is what is
 * named; a link may hold both, each row about its own value (#309);
 * and a locked link, or a body that is not a bar, gets the model's refusal.
 */
describe('the right-click menu, on a bar that can hold a value', () => {
  let harness: ReturnType<typeof createBuilderHarness>;

  beforeEach(() => {
    harness = createBuilderHarness();
    harness.tabs.setTab(TabID.EDIT);
  });

  it('offers both holds with the value each would hold', () => {
    const parts = fourBar(harness.mechanism);
    const model = harness.builder.build(parts.crank, noHandlers);
    const length = row(model, 'Fixed Length')!;
    const angle = row(model, 'Fixed Angle')!;
    expect(length.kind).toBe('toggle');
    expect(length.checked).toBe(false);
    expect(length.refusal).toBeUndefined();
    expect(length.hint).toMatch(/^2/);
    expect(angle.hint).toMatch(/^90/);
  });

  it('checks the held one and offers the other as a second hold', () => {
    const parts = fourBar(harness.mechanism);
    parts.crank.hold = 'length';
    const model = harness.builder.build(parts.crank, noHandlers);
    expect(row(model, 'Fixed Length')!.checked).toBe(true);
    expect(row(model, 'Fixed Length')!.hint).toBeUndefined();
    // The value it would hold, not a warning: the angle joins the length (#309).
    expect(row(model, 'Fixed Angle')!.hint).toMatch(/deg/);
    expect(row(model, 'Fixed Angle')!.tip).toContain('length and angle');
    expect(model.header?.subtitle).toContain('fixed length');
  });

  it('holds both, and releases one without the other', () => {
    const parts = fourBar(harness.mechanism);
    row(harness.builder.build(parts.crank, noHandlers), 'Fixed Length')!.action();
    row(harness.builder.build(parts.crank, noHandlers), 'Fixed Angle')!.action();
    expect(parts.crank.hold).toBe('both');
    const model = harness.builder.build(parts.crank, noHandlers);
    expect(row(model, 'Fixed Length')!.checked).toBe(true);
    expect(row(model, 'Fixed Angle')!.checked).toBe(true);
    // Neither single-hold tip is true while both stand: the link neither
    // rotates nor slides along a line, so both rows say what it does do.
    expect(row(model, 'Fixed Length')!.tip).toContain('length and angle');
    expect(row(model, 'Fixed Angle')!.tip).toContain('length and angle');
    expect(model.header?.subtitle).toContain('fixed length and angle');
    row(model, 'Fixed Length')!.action();
    expect(parts.crank.hold).toBe('angle');
  });

  it('sets and releases the hold through the mechanism', () => {
    const parts = fourBar(harness.mechanism);
    row(harness.builder.build(parts.crank, noHandlers), 'Fixed Angle')!.action();
    expect(parts.crank.hold).toBe('angle');
    row(harness.builder.build(parts.crank, noHandlers), 'Fixed Angle')!.action();
    expect(parts.crank.hold).toBeUndefined();
  });

  it('refuses both on a locked link, and on a body that is not a bar', () => {
    const parts = fourBar(harness.mechanism);
    parts.o.locked = true;
    parts.a.locked = true;
    const locked = harness.builder.build(parts.crank, noHandlers);
    expect(row(locked, 'Fixed Length')!.refusal?.short).toBe('locked in place');
    const body = harness.builder.build(parts.coupler, noHandlers);
    expect(row(body, 'Fixed Angle')!.refusal?.short).toBe('two-joint links only');
  });

  it('tells a joint on a held bar what confines it, in its subtitle', () => {
    const parts = fourBar(harness.mechanism);
    parts.crank.hold = 'length';
    const model = harness.builder.build(parts.a, noHandlers);
    expect(model.header?.subtitle).toContain('on fixed OA');
    expect(row(model, 'Free to Move')).toBeUndefined();
  });
});

/**
 * The three cards a cylinder has, where it used to have one and a half.
 *
 * Either member opened the *cylinder's* card until Stage 2c of
 * `docs/joint-type-and-cylinder-plan.md`, the joint it slides on could not be
 * clicked at all, and each of its two end joints said "Barrel joint · Cylinder
 * AB" whichever end it was. The claim now is the same one the rest of this file
 * makes: the square, the two members and the two ends each say what they are,
 * and every gray row quotes the model that closes it.
 */
describe('the right-click menu, on a cylinder', () => {
  let harness: ReturnType<typeof createBuilderHarness>;
  let previousObjectScale: number;

  /** One cylinder on a bare grid, drawn the way the canvas draws one. */
  function cylinder() {
    harness.mechanism.createCylinderFrom(new Coord(0, 0), new Coord(6 * S, 0));
    return harness.mechanism.sealedStructures()[0];
  }

  beforeEach(() => {
    // The object scale is process-wide static state and sizes a cylinder's
    // minimum span, so it is pinned here the way `cylinder-lifecycle.spec.ts`
    // pins it.
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1 * S);
    harness = createBuilderHarness();
    harness.tabs.setTab(TabID.EDIT);
  });

  afterEach(() => SettingsService._objectScale.next(previousObjectScale));

  describe('the joint it slides on', () => {
    it('is headed as the slider of the whole part, not of the half it hangs on', () => {
      const sealed = cylinder();
      const model = harness.builder.build(sealed.seal, noHandlers);
      expect(model.header?.title).toBe(`Joint ${sealed.seal.id}`);
      expect(model.header?.subtitle).toBe(
        `Slider · Cylinder ${sealed.mountA.id}${sealed.mountB.id}`
      );
    });

    it('is Prismatic, and says the other three are inside a cylinder', () => {
      const sealed = cylinder();
      const choice = harness.builder.build(sealed.seal, noHandlers).choice!;
      expect(choice.chosen).toBe(JOINT_TYPES.indexOf('prismatic'));
      expect(choice.options[choice.chosen].refusal).toBeUndefined();
      for (const [index, option] of choice.options.entries()) {
        if (index === choice.chosen) continue;
        expect(option.refusal?.short, option.label).toBe('inside a cylinder');
      }
    });

    it('takes no third body, in the words the model refuses one with', () => {
      const sealed = cylinder();
      const said = refuseAttach(sealed.seal, harness.grid.operationContext())!;
      const model = harness.builder.build(sealed.seal, noHandlers);
      for (const label of ['Link', 'Cylinder', 'Force']) {
        expect(row(model, label)!.refusal?.short, label).toBe(said.short);
        expect(row(model, label)!.refusal?.long, label).toBe(said.long);
      }
      expect(said.short).toBe('inside a cylinder');
    });

    it('sends a ground to one of the joints at the ends, quoting the model', () => {
      const sealed = cylinder();
      const said = refuseGround(sealed.seal, harness.grid.operationContext())!;
      const grounded = row(harness.builder.build(sealed.seal, noHandlers), 'Grounded')!;
      expect(grounded.refusal?.short).toBe('ground an end joint instead');
      expect(grounded.refusal?.long).toBe(said.long);
    });

    it('is where the drive is set, and the row works', () => {
      const sealed = cylinder();
      const driven = row(harness.builder.build(sealed.seal, noHandlers), 'Driven Input')!;
      expect(driven.refusal).toBeUndefined();
      expect(driven.checked).toBe(false);
      harness.mechanism.activeObjService.updateSelectedObj(sealed.seal);
      driven.action();
      expect(harness.mechanism.sealedStructures()[0].seal.input).toBe(true);
      expect(row(harness.builder.build(sealed.seal, noHandlers), 'Driven Input')!.checked).toBe(
        true
      );
    });

    it('locks, and its delete row names the cascade', () => {
      const sealed = cylinder();
      const model = harness.builder.build(sealed.seal, noHandlers);
      expect(model.header?.lock?.shortcut).toBe('edit.lock');
      expect(labels(model)).toContain('Delete Joint');
    });
  });

  describe('a joint at either end', () => {
    it('is a pin like any other, named by the member it is on', () => {
      const sealed = cylinder();
      harness.mechanism.activeObjService.updateSelectedObj(sealed.mountA);
      harness.mechanism.toggleGround();
      const end = harness.mechanism.sealedStructures()[0];
      const model = harness.builder.build(end.mountA, noHandlers);
      expect(model.header?.title).toBe(`Joint ${end.mountA.id}`);
      expect(model.header?.subtitle).toBe(`Ground pin · Barrel ${end.mountA.id}${end.seal.id}`);
      // And the far end, which nothing else is attached to, gets the words any
      // free point on one body gets. "Like any other" is the whole of D13: it
      // is described by what it is, not by which cylinder it belongs to.
      expect(harness.builder.build(end.mountB, noHandlers).header?.subtitle).toBe(
        `Tracer · Rod ${end.seal.id}${end.mountB.id}`
      );
    });

    it('grounds, attaches and changes type, and still names the cascade', () => {
      const sealed = cylinder();
      const model = harness.builder.build(sealed.mountA, noHandlers);
      expect(row(model, 'Grounded')!.refusal).toBeUndefined();
      expect(row(model, 'Link')!.refusal).toBeUndefined();
      expect(row(model, 'Cylinder')!.refusal).toBeUndefined();
      // A block on an end joint is a carriage, which is how a boom is drawn.
      const choice = model.choice!;
      const slot = choice.options[JOINT_TYPES.indexOf('pin-in-slot')];
      expect(slot.refusal).toBeUndefined();
      expect(labels(model)).toContain('Delete Joint');
    });
  });

  describe('each member', () => {
    it('is headed as the half of the part it is, under the part', () => {
      const sealed = cylinder();
      const barrel = harness.builder.build(sealed.barrel, noHandlers);
      expect(barrel.header?.title).toBe(`Barrel ${sealed.mountA.id}${sealed.seal.id}`);
      expect(barrel.header?.subtitle).toBe(`Cylinder ${sealed.mountA.id}${sealed.mountB.id}`);
      const rod = harness.builder.build(sealed.rod, noHandlers);
      expect(rod.header?.title).toBe(`Rod ${sealed.seal.id}${sealed.mountB.id}`);
      expect(rod.header?.subtitle).toBe(barrel.header?.subtitle);
    });

    it('offers no Attach group, no drive and no display shape', () => {
      const sealed = cylinder();
      const model = harness.builder.build(sealed.barrel, noHandlers);
      expect(model.groups.map((group) => group.label)).not.toContain('Attach');
      for (const gone of [
        'Link',
        'Cylinder',
        'Tracer Point',
        'Force',
        'Duplicate Link',
        'Driven Input',
        'Drawn as a Disc',
      ]) {
        expect(labels(model), gone).not.toContain(gone);
      }
      expect(labels(model)).toContain('Delete Cylinder');
      expect(labels(model)).toContain('Delete Entire Mechanism');
    });

    it('holds its own length and the whole part’s angle (decision S5)', () => {
      const sealed = cylinder();
      const barrel = harness.builder.build(sealed.barrel, noHandlers);
      expect(row(barrel, 'Fixed Length')!.hint).toBeTruthy();
      expect(row(barrel, 'Fixed Angle')!.hint).toBeTruthy();

      row(barrel, 'Fixed Angle')!.action();
      // The angle is the part's: fixed from the barrel, it reads fixed on the
      // rod, which is a thing `holdOf`'s one value cannot say.
      expect(row(harness.builder.build(sealed.barrel, noHandlers), 'Fixed Angle')!.checked).toBe(
        true
      );
      expect(row(harness.builder.build(sealed.rod, noHandlers), 'Fixed Angle')!.checked).toBe(true);

      // And its own length is a second, independent tick on the same card.
      row(harness.builder.build(sealed.rod, noHandlers), 'Fixed Length')!.action();
      const rod = harness.builder.build(sealed.rod, noHandlers);
      expect(row(rod, 'Fixed Length')!.checked).toBe(true);
      expect(row(rod, 'Fixed Angle')!.checked).toBe(true);
      expect(row(harness.builder.build(sealed.barrel, noHandlers), 'Fixed Length')!.checked).toBe(
        false
      );
    });

    it('refuses both padlocks while the part is locked', () => {
      const sealed = cylinder();
      harness.mechanism.toggleLock(sealed.rod);
      const model = harness.builder.build(sealed.barrel, noHandlers);
      expect(row(model, 'Fixed Length')!.refusal?.short).toBe('locked in place');
      expect(row(model, 'Fixed Angle')!.refusal?.short).toBe('locked in place');
      expect(model.header?.lock?.locked).toBe(true);
    });
  });

  /**
   * A bracket welded to a barrel mount is a body whose *id* holds N, the joint
   * the drawing never shows. It was headed `Link AA1D`, subtitled "Joints A,
   * A1, D" and offered as `Link AA1D` in the delete cascade of every joint on
   * it -- three surfaces naming a letter the reader cannot find anywhere.
   */
  describe('a body welded to a barrel mount', () => {
    /** The cylinder, a bar on its barrel mount, and the weld that fuses them. */
    function bracket() {
      const sealed = cylinder();
      const mount = sealed.mountA as RealJoint;
      const tip = new RevJoint('W', mount.x - 2 * S, mount.y + 3 * S);
      harness.mechanism.joints.push(tip);
      harness.mechanism.links.push(new RealLink(mount.id + tip.id, [mount, tip]));
      harness.mechanism.finishStructuralEdit(true);
      harness.active.updateSelectedObj(mount);
      harness.mechanism.weldJoint();
      harness.mechanism.finishStructuralEdit(true);
      const body = harness.mechanism.links.find(
        (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
      )!;
      return { part: harness.mechanism.sealedStructures()[0], body, mount, tip };
    }

    it('is headed and subtitled with the joints a reader can point at', () => {
      const { part, body, tip } = bracket();
      const model = harness.builder.build(body, noHandlers);
      expect(body.id).toContain(part.inner.id);
      expect(model.header!.title).toBe(`Link ${[part.mountA.id, tip.id].sort().join('')}`);
      expect(model.header!.title).not.toContain(part.inner.id);
      expect(model.header!.subtitle).toBe(`Compound · Joints ${part.mountA.id}, ${tip.id}`);
    });

    it('is named that way in the cascade of the joint that would take it', () => {
      const { part, body, tip } = bracket();
      const model = harness.builder.build(tip, noHandlers);
      // By prefix: the cascade is written into the label itself, which is the
      // whole point -- "Delete Joint (and Link AD)".
      const takes = rows(model).find((one) => one.label.startsWith('Delete Joint'))!;
      expect(takes.detail).not.toContain(part.inner.id);
      expect(takes.detail).toContain(`Link ${[part.mountA.id, tip.id].sort().join('')}`);
      // And the body's own delete row names it the same way.
      const own = rows(harness.builder.build(body, noHandlers)).find((one) =>
        one.label.startsWith('Delete Link')
      )!;
      expect(own.detail).not.toContain(part.inner.id);
    });
  });

  describe('the counts a reader can check against the screen (D14)', () => {
    it('counts the square and never the end the part derives', () => {
      const sealed = cylinder();
      const visible = harness.mechanism.visibleJoints().map((joint) => joint.id);
      expect(visible).toContain(sealed.seal.id);
      expect(visible).not.toContain(sealed.inner.id);
      expect(harness.mechanism.lockCounts().total).toBe(3);

      // Grounded, so there is a machine for the row to name: the cylinder is
      // four joints in the model and three on the screen.
      harness.mechanism.activeObjService.updateSelectedObj(sealed.mountA);
      harness.mechanism.toggleGround();
      const machine = harness.mechanism.sealedStructures()[0];
      const model = harness.builder.build(machine.seal, noHandlers);
      expect(harness.mechanism.partitions[0].ownJoints.length).toBe(4);
      expect(row(model, 'Delete Entire Mechanism')!.hint).toBe('3 joints');
    });

    it('leaves Lock All counting the marks it sets that anyone can see', () => {
      const sealed = cylinder();
      harness.mechanism.setAllLocks(true);
      const grid = harness.builder.build('grid', noHandlers);
      expect(row(grid, 'Unlock All')!.hint).toBe('3 locked');
      expect(row(grid, 'Lock All')!.refusal?.short).toBe('all locked');
      // The derived end is marked with the rest -- unlocking one joint has to
      // free exactly that joint -- it is simply not counted.
      expect((sealed.inner as RealJoint).locked).toBe(true);
    });
  });

  describe('Place in Slot menu row', () => {
    it('is offered on a joint when another eligible link exists and invokes the handler', () => {
      const parts = fourBar(harness.mechanism);
      const placeInSlot = vi.fn();
      const model = harness.builder.build(parts.a, { ...noHandlers, placeInSlot });
      const item = row(model, 'Place in Slot');

      expect(item).toBeDefined();
      expect(item!.refusal).toBeUndefined();
      item!.action();
      expect(placeInSlot).toHaveBeenCalledWith(parts.a);
    });

    it('is refused with a clear reason when no other eligible link exists or the joint is locked', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 2 * S, 0);
      const ab = new RealLink('AB', [a, b], 1, 1);
      harness.mechanism.joints = [a, b];
      harness.mechanism.links = [ab];
      harness.mechanism.forces = [];
      wireGraph(harness.mechanism);

      const noOther = row(harness.builder.build(a, noHandlers), 'Place in Slot')!;
      expect(noOther.refusal?.short).toBe('no other link');
      expect(noOther.refusal?.long).toContain('Draw another link first');

      const c = new RevJoint('C', 0, 2 * S);
      const d = new RevJoint('D', 2 * S, 2 * S);
      const cd = new RealLink('CD', [c, d], 1, 1);
      harness.mechanism.joints.push(c, d);
      harness.mechanism.links.push(cd);
      wireGraph(harness.mechanism);
      a.locked = true;

      const lockedRow = row(harness.builder.build(a, noHandlers), 'Place in Slot')!;
      expect(lockedRow.refusal?.short).toBe('locked');
      expect(lockedRow.refusal?.long).toContain('Unlock this joint first');
    });
  });
});

describe('tutorial menu locks', () => {
  // A lock refuses gestures and nothing else, and the tutorial never takes it
  // away: what a learner practices during a lesson is what the app does after.
  it('leaves group locking live during a guided step', () => {
    const { builder, mechanism, active } = createBuilderHarness();
    const { crank, coupler } = fourBar(mechanism);
    active.replacePartSelection(coupler);
    active.togglePartSelection(crank);
    const lock = builder.build(coupler, {
      ...noHandlers,
      tutorialGuide: () => ({ action: 'slot', slotLink: coupler }),
    }).header!.lock!;
    expect(lock.refusal).toBeUndefined();
    lock.action();
    expect(mechanism.isLockedTarget(coupler)).toBe(true);
    expect(mechanism.isLockedTarget(crank)).toBe(true);
  });

  it('locks and unlocks in guided steps and in review', () => {
    const { builder, mechanism } = createBuilderHarness();
    const { a } = fourBar(mechanism);
    let guide: TutorialEditorGuide = { action: 'ground', joints: [a] };
    const headerLock = () =>
      builder.build(a, { ...noHandlers, tutorialGuide: () => guide }).header!.lock!;
    expect(headerLock().refusal).toBeUndefined();
    headerLock().action();
    expect(mechanism.isLockedTarget(a)).toBe(true);

    guide = { action: 'review' };
    expect(headerLock().refusal).toBeUndefined();
    headerLock().action();
    expect(mechanism.isLockedTarget(a)).toBe(false);
  });
});
