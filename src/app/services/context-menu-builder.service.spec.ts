import { AnalysisPanelStateService } from './analysis-panel-state.service';
import { LinkTraceService } from './link-trace.service';
import { Injector } from '@angular/core';
import { ContextMenuBuilderService, MenuHandlers } from './context-menu-builder.service';
import { VectorTraceService } from './vector-trace.service';
import { ContextMenuModel, MenuRow } from '../component/BLOCKS/context-menu/menu-model';
import { ActiveObjService } from './active-obj.service';
import { ColorService } from './color.service';
import { DragStateService } from './drag-state.service';
import { EditPermissionService } from './edit-permission.service';
import { GridUtilsService } from './grid-utils.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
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
import { Link, RealLink } from '../model/link';
import { MODEL_SCALE } from '../model/render-scale';
import { JOINT_TYPES, JointType, refuseJointType } from '../model/joint-type';
import { refuseAttach, refuseGround } from '../model/joint-operation-permission';
import { describeActuatorRefusal } from '../model/actuator';
import { refuseForceOnJoint } from '../model/force-on-joint';
import { refusePlaceInSlot } from '../model/drop-target';
import { MultiEditService } from './multi-edit.service';
import { JointTypeService } from './joint-type.service';
import { SplitJointService } from './split-joint.service';
import type { TutorialEditorGuide } from '../model/tutorial-editor-guide';
import { SelectionBatchService } from './selection-batch.service';

/**
 * What the right-click menu offers, and whether it grays it.
 *
 * Every refusal is written somewhere else -- `describeActuatorRefusal`,
 * `refuseJointType`, `refuseAttach`, the permission model -- and the menu may
 * only quote it. So where a model refusal exists, a grayed row is checked to
 * carry that very refusal rather than a sentence restated here.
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
      { provide: SaveHistoryService, useValue: { save: () => {} } },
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
    ],
  });
  return {
    builder: injector.get(ContextMenuBuilderService),
    mechanism: injector.get(MechanismService),
    tabs: injector.get(SelectedTabService),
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

/** A row whose label carries a count or a cascade after its name. */
function rowStarting(model: ContextMenuModel, prefix: string): MenuRow {
  return rows(model).find((one) => one.label.startsWith(prefix))!;
}

function labels(model: ContextMenuModel): string[] {
  return rows(model).map((one) => one.label);
}

function typeOption(model: ContextMenuModel, type: JointType) {
  return model.choice!.options[JOINT_TYPES.indexOf(type)];
}

describe('the right-click menu', () => {
  let harness: ReturnType<typeof createBuilderHarness>;

  beforeEach(() => {
    harness = createBuilderHarness();
    harness.tabs.setTab(TabID.EDIT);
  });

  describe('multi-selection target', () => {
    it('runs each group action once', () => {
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

      rowStarting(model, 'Duplicate Selected').action();
      rowStarting(model, 'Delete Selected').action();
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

      expect(rowStarting(model, 'Delete Selected').disabled).toBe(false);
    });

    it('carries the joint switches, unchecked when the group disagrees', () => {
      // The same switches the one-joint menu carries: a reader who has learned
      // where Grounded is should not learn again because they selected two.
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.o);
      harness.active.togglePartSelection(parts.a);

      const model = harness.builder.build(parts.a, noHandlers);
      expect(model.header?.lock).toBeDefined();
      expect(model.choice?.options.length).toBe(JOINT_TYPES.length);
      // O is ground and A is not, so there is no one state to show.
      expect(row(model, 'Grounded')!.checked).toBe(false);
      // And no length or angle rows: those belong to bars.
      expect(labels(model)).not.toContain('Fixed Length');
    });

    it('grays Driven Input, because a machine has one', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.a);
      harness.active.togglePartSelection(parts.c);

      expect(row(harness.builder.build(parts.a, noHandlers), 'Driven Input')!.disabled).toBe(true);
    });

    it('grays a group type for the reason one joint would have been grayed for', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.a);
      harness.active.togglePartSelection(parts.t);

      const model = harness.builder.build(parts.a, noHandlers);
      // T is a tracer on one link, so there is nothing at it to fuse.
      expect(typeOption(model, 'welded').refusal?.long).toContain(
        harness.grid.weldRefusal(parts.t)!.long
      );
    });

    it('carries the two held values for a selection of bars, and nothing else', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.crank);
      harness.active.togglePartSelection(parts.rocker);

      const model = harness.builder.build(parts.crank, noHandlers);
      expect(labels(model)).toEqual(expect.arrayContaining(['Fixed Length', 'Fixed Angle']));
      expect(labels(model)).not.toContain('Grounded');
      expect(row(model, 'Fixed Length')!.disabled).toBe(false);

      row(model, 'Fixed Length')!.action();
      expect([parts.crank.hold, parts.rocker.hold]).toEqual(['length', 'length']);
    });

    it('and refuses them on a body of three joints, which has neither', () => {
      const parts = fourBar(harness.mechanism);
      harness.active.replacePartSelection(parts.crank);
      harness.active.togglePartSelection(parts.coupler);

      const model = harness.builder.build(parts.crank, noHandlers);
      expect(row(model, 'Fixed Length')!.disabled).toBe(true);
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
      const said = harness.permission.menuRefusal('create');
      expect(said).toBeTruthy();
      for (const target of ['Grid', parts.t, parts.coupler]) {
        const model = harness.builder.build(target, noHandlers);
        expect(row(model, 'Link')!.refusal).toEqual(said);
        expect(row(model, 'Cylinder')!.refusal).toEqual(said);
      }
    }
  });

  describe('refusals come from the model', () => {
    it('grays the input on a joint where three bodies meet', () => {
      const parts = fourBar(harness.mechanism);
      // A fourth body at A: three links now meet there.
      const extra = new RevJoint('X', -2 * S, 2 * S);
      harness.mechanism.joints.push(extra);
      harness.mechanism.links.push(new RealLink('AX', [parts.a, extra], 1, 1));
      wireGraph(harness.mechanism);

      const driven = row(harness.builder.build(parts.a, noHandlers), 'Driven Input')!;
      expect(driven.disabled).toBe(true);
      expect(driven.refusal).toEqual(describeActuatorRefusal(parts.a));
    });

    it('grays the weld on a joint with nothing to fuse', () => {
      const parts = fourBar(harness.mechanism);
      const welded = typeOption(harness.builder.build(parts.t, noHandlers), 'welded');
      expect(welded.refusal).toBeDefined();
      expect(welded.refusal).toEqual(
        refuseJointType(parts.t, 'welded', harness.grid.operationContext())
      );
    });

    it('leaves both directions of a mutually exclusive pair usable', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.input = true;
      const model = harness.builder.build(parts.a, noHandlers);
      // Welded grays on a driven joint...
      const welded = typeOption(model, 'welded');
      expect(welded.refusal).toBeDefined();
      expect(welded.refusal).toEqual(
        refuseJointType(parts.a, 'welded', harness.grid.operationContext())
      );
      // ...and the switch that resolves it stays live.
      expect(row(model, 'Driven Input')!.disabled).toBe(false);
      expect(row(model, 'Driven Input')!.checked).toBe(true);
    });

    it('will not anchor a load where two links share the pin', () => {
      const parts = fourBar(harness.mechanism);
      const said = refuseForceOnJoint(parts.a)!;
      expect(row(harness.builder.build(parts.a, noHandlers), 'Force')!.refusal).toEqual({
        short: said.short,
        long: said.long,
      });
      // And offers it where the answer is unambiguous.
      expect(row(harness.builder.build(parts.t, noHandlers), 'Force')!.disabled).toBe(false);
    });

    it('grays a disc on a link with no fixed pin to sweep about', () => {
      const parts = fourBar(harness.mechanism);
      const disc = (link: RealLink) =>
        row(harness.builder.build(link, noHandlers), 'Drawn as a Disc')!.disabled;
      expect(disc(parts.coupler)).toBe(true);
      // The crank turns about a grounded pin, so it may be drawn as one.
      expect(disc(parts.crank)).toBe(false);
    });
  });

  describe('locks', () => {
    it('leaves a locked part its delete row', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      const model = harness.builder.build(parts.a, noHandlers);
      expect(model.header?.lock?.locked).toBe(true);
      expect(rows(model).find((one) => one.destructive)!.disabled).toBe(false);
      // Its own switch stays live: one click here frees it.
      expect(model.header?.lock?.refusal).toBeUndefined();
    });

    it('still attaches new parts to a locked link or joint', () => {
      // A lock holds the part where it is; a new part built onto it moves
      // nothing that is held. Graying these made the mark mean "nothing may
      // touch this", which is not what a padlock claims.
      const parts = fourBar(harness.mechanism);
      parts.o.locked = true;
      parts.a.locked = true;
      const cases: [RealLink | RealJoint, string[]][] = [
        [parts.crank, ['Link', 'Cylinder', 'Tracer Point', 'Force']],
        [parts.a, ['Link', 'Cylinder']],
      ];
      for (const [target, attach] of cases) {
        const model = harness.builder.build(target, noHandlers);
        for (const label of attach) expect(row(model, label)!.disabled, label).toBe(false);
      }
    });

    it('counts what Lock All and Unlock All would touch, and never grays both', () => {
      const parts = fourBar(harness.mechanism);
      parts.a.locked = true;
      const counts = harness.mechanism.lockCounts();
      const model = harness.builder.build('grid', noHandlers);
      expect(row(model, 'Lock All')!.hint).toContain(String(counts.open));
      expect(row(model, 'Unlock All')!.hint).toContain(String(counts.locked));
      expect(row(model, 'Lock All')!.disabled).toBe(false);
      expect(row(model, 'Unlock All')!.disabled).toBe(false);
    });
  });

  it('grays Duplicate Link on a welded compound rather than doing nothing', () => {
    const parts = fourBar(harness.mechanism);
    parts.coupler.subset = [parts.crank, parts.rocker];
    expect(row(harness.builder.build(parts.coupler, noHandlers), 'Duplicate Link')!.disabled).toBe(
      true
    );
  });

  describe('cascades are named, not confirmed', () => {
    it('names what the model says deleting a link or a joint would take', () => {
      const parts = fourBar(harness.mechanism);
      // O is on the crank alone and goes with it; deleting A leaves the crank
      // with one end, while the three-joint coupler survives.
      const cases: [RevJoint | RealLink, string[]][] = [
        [parts.crank, harness.mechanism.jointsOrphanedByDeleting(parts.crank).map((j) => j.id)],
        [parts.a, harness.mechanism.linksRemovedByDeleting(parts.a).map((l) => l.id)],
      ];
      for (const [target, predicted] of cases) {
        expect(predicted.length).toBeGreaterThan(0);
        const remove = rows(harness.builder.build(target, noHandlers)).find((r) => r.destructive)!;
        for (const id of predicted) expect(remove.detail).toContain(id);
      }
    });

    it('counts the joints the whole-mechanism delete would take, on a joint or a link', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      const visible = harness.mechanism.partitions[0].ownJoints.length;
      for (const target of [parts.a, parts.coupler]) {
        const machine = rowStarting(harness.builder.build(target, noHandlers), 'Delete Entire');
        expect(machine.destructive).toBe(true);
        expect(machine.hint).toContain(String(visible));
        expect(machine.disabled).toBe(false);
      }
    });

    it('will not offer to delete a machine a loose part is in no part of', () => {
      // Nothing partitioned, so no part belongs to a machine -- the state a bar
      // dropped on the grid on its own is in.
      const parts = fourBar(harness.mechanism);
      expect(
        rowStarting(harness.builder.build(parts.a, noHandlers), 'Delete Entire').disabled
      ).toBe(true);
    });

    it('takes the whole machine when the row is used', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      rowStarting(harness.builder.build(parts.crank, noHandlers), 'Delete Entire').action();
      expect(harness.mechanism.joints.length).toBe(0);
      expect(harness.mechanism.links.length).toBe(0);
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

    it('offers a link the two rates at its CoM in either mode, and no force of its own', () => {
      // A reaction is carried at a joint, so the row is absent rather than
      // grayed -- a fact about the kind of part, not about this drawing.
      const parts = fourBar(harness.mechanism);
      for (const mode of [TabID.ANALYZE, TabID.FORCE]) {
        harness.tabs.setTab(mode);
        const vectors = labels(harness.builder.build(parts.coupler, noHandlers)).filter((one) =>
          one.endsWith('Vectors')
        );
        expect(vectors).toEqual(['Velocity Vectors', 'Acceleration Vectors']);
      }
    });

    it('grays a vector on a machine that does not solve', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      harness.tabs.setTab(TabID.ANALYZE);
      // No input, so nothing has a cycle to take a velocity from.
      const velocity = row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!;
      expect(harness.mechanism.isPartSimulatable(parts.a)).toBe(false);
      expect(velocity.disabled).toBe(true);
    });

    it('keeps the switch it was given', () => {
      const parts = fourBar(harness.mechanism);
      harness.tabs.setTab(TabID.ANALYZE);
      const velocity = () => row(harness.builder.build(parts.a, noHandlers), 'Velocity Vectors')!;
      velocity().action();
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'velocity')).toBe(true);
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'acceleration')).toBe(false);
      expect(velocity().checked).toBe(true);
      velocity().action();
      expect(harness.mechanism.isVectorTraceOn(parts.a, 'velocity')).toBe(false);
    });

    it('will not offer analysis of a part that is in no mechanism', () => {
      // Nothing has been partitioned, so no part belongs to a machine yet.
      const parts = fourBar(harness.mechanism);
      expect(harness.builder.build(parts.a, noHandlers).header?.crossing?.refusal).toBeDefined();
    });

    it('asks the part which machine it is in, not the drawing', () => {
      const parts = fourBar(harness.mechanism);
      harness.mechanism.updateMechanism();
      const inside = harness.builder.build(parts.a, noHandlers).header?.crossing;
      expect(!!inside?.refusal).toBe(!harness.mechanism.isPartSimulatable(parts.a));
    });

    it('offers Edit as a recovery route during guided construction', () => {
      const { a } = fourBar(harness.mechanism);
      const handlers = {
        ...noHandlers,
        tutorialGuide: () => ({ action: 'input' as const, joints: [a] }),
      };
      harness.tabs.setTab(TabID.ANALYZE);
      const back = harness.builder.build(a, handlers).header?.crossing;
      expect(back?.refusal).toBeUndefined();
      back?.action();
      expect(harness.tabs.getCurrentTab()).toBe(TabID.EDIT);
      expect(harness.builder.build(a, handlers).header?.crossing?.refusal).toBeDefined();
    });

    it('offers no grid rows in Synthesis', () => {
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
    const pivot = rowStarting(harness.builder.build(parts.a, noHandlers), 'Delete Joint');
    expect(pivot.disabled).toBe(true);
    pivot.action();
    expect(harness.mechanism.joints).toContain(parts.a);

    harness.active.updateSelectedObj(parts.t);
    const tracer = rowStarting(harness.builder.build(parts.t, noHandlers), 'Delete Joint');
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
    expect(row(joint, 'Grounded')!.disabled).toBe(true);
    expect(joint.header?.lock?.refusal).toBeDefined();
    expect(
      joint.choice!.options.every((option, i) => i === joint.choice!.chosen || option.refusal)
    ).toBe(true);
    const body = harness.builder.build(parts.crank, noHandlers);
    expect(row(body, 'Tracer Point')!.disabled).toBe(false);
    expect(row(body, 'Force')!.disabled).toBe(false);
    for (const label of ['Drawn as a Disc', 'Fixed Length', 'Fixed Angle']) {
      expect(row(body, label)!.disabled, label).toBe(true);
    }
    expect(body.header?.lock?.refusal).toBeDefined();
    expect(rowStarting(body, 'Duplicate Link').disabled).toBe(true);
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
      expect(row(paused, 'Grounded')!.disabled).toBe(true);
      // A trace is a view of the mechanism, not a change to it -- so parking
      // mid-cycle, which is exactly when a reader wants one, leaves it live.
      expect(row(paused, 'Trace Path')!.disabled).toBe(false);
      expect(paused.header?.lock?.refusal).toBeUndefined();
      // Even a tracer point: an annotation waits for the start.
      expect(rowStarting(paused, 'Delete Joint').disabled).toBe(true);
      const body = harness.builder.build(parts.crank, noHandlers);
      for (const label of ['Tracer Point', 'Force', 'Link']) {
        expect(row(body, label)!.disabled, label).toBe(true);
      }
      for (const label of ['Drawn as a Disc', 'Fixed Length', 'Fixed Angle']) {
        expect(row(body, label)!.disabled, label).toBe(false);
      }
      expect(body.header?.lock?.refusal).toBeUndefined();
      expect(rowStarting(body, 'Delete Link').disabled).toBe(true);

      harness.mechanism.isPlaying = true;
      const running = harness.builder.build(parts.t, noHandlers);
      expect(row(running, 'Grounded')!.disabled).toBe(true);
      // Including the trace, while it runs. `showCurve` is serialized, and
      // undo is blocked here -- so a toggle made now could not be taken back.
      expect(row(running, 'Trace Path')!.disabled).toBe(true);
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
      // undo -- gated on isAnimating() -- refused. They now give one answer.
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
      expect(row(model, 'Grounded')!.disabled).toBe(true);
      expect(harness.grid.canRestoreHistory()).toBe(true);
      expect(row(model, 'Trace Path')!.disabled).toBe(false);

      harness.mechanism.isPlaying = true;
      const running = harness.builder.build(first.joints[1], noHandlers);
      expect(rows(running).some((r) => r.refusal)).toBe(true);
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
 * and a locked link, or a body that is not a bar, is refused.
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
    expect(length.checked).toBe(false);
    expect(length.disabled).toBe(false);
    expect(length.hint).toMatch(/^2/);
    expect(row(model, 'Fixed Angle')!.hint).toMatch(/^90/);
  });

  it('checks the held one and offers the other as a second hold', () => {
    const parts = fourBar(harness.mechanism);
    parts.crank.hold = 'length';
    const model = harness.builder.build(parts.crank, noHandlers);
    expect(row(model, 'Fixed Length')!.checked).toBe(true);
    expect(row(model, 'Fixed Length')!.hint).toBeUndefined();
    // The value it would hold, not a warning: the angle joins the length (#309).
    expect(row(model, 'Fixed Angle')!.hint).toBeDefined();
  });

  it('holds both, and releases each without the other', () => {
    const parts = fourBar(harness.mechanism);
    const press = (label: string) => row(harness.builder.build(parts.crank, noHandlers), label)!;
    press('Fixed Length').action();
    press('Fixed Angle').action();
    expect(parts.crank.hold).toBe('both');
    expect(press('Fixed Length').checked).toBe(true);
    expect(press('Fixed Angle').checked).toBe(true);
    press('Fixed Length').action();
    expect(parts.crank.hold).toBe('angle');
    press('Fixed Angle').action();
    expect(parts.crank.hold).toBeUndefined();
  });

  it('refuses both on a locked link, and on a body that is not a bar', () => {
    const parts = fourBar(harness.mechanism);
    parts.o.locked = true;
    parts.a.locked = true;
    for (const link of [parts.crank, parts.coupler]) {
      const model = harness.builder.build(link, noHandlers);
      expect(row(model, 'Fixed Length')!.disabled, link.id).toBe(true);
      expect(row(model, 'Fixed Angle')!.disabled, link.id).toBe(true);
    }
  });
});

/**
 * The three cards a cylinder has: the seal, the two members and the two ends
 * each say what they are, and every gray row quotes the model that closes it
 * (Stage 2c of `docs/joint-type-and-cylinder-plan.md`).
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
    it('is Prismatic, and refuses the other three types', () => {
      const sealed = cylinder();
      const choice = harness.builder.build(sealed.seal, noHandlers).choice!;
      expect(choice.chosen).toBe(JOINT_TYPES.indexOf('prismatic'));
      for (const [index, option] of choice.options.entries()) {
        expect(!!option.refusal, option.label).toBe(index !== choice.chosen);
      }
    });

    it('takes no third body, quoting the model', () => {
      const sealed = cylinder();
      const said = refuseAttach(sealed.seal, harness.grid.operationContext())!;
      const model = harness.builder.build(sealed.seal, noHandlers);
      for (const label of ['Link', 'Cylinder', 'Force']) {
        expect(row(model, label)!.refusal, label).toEqual({ short: said.short, long: said.long });
      }
    });

    it('sends a ground to one of the joints at the ends, quoting the model', () => {
      const sealed = cylinder();
      const said = refuseGround(sealed.seal, harness.grid.operationContext())!;
      const grounded = row(harness.builder.build(sealed.seal, noHandlers), 'Grounded')!;
      expect(grounded.refusal).toEqual({ short: said.short, long: said.long });
    });

    it('is where the drive is set, and the row works', () => {
      const sealed = cylinder();
      const driven = row(harness.builder.build(sealed.seal, noHandlers), 'Driven Input')!;
      expect(driven.disabled).toBe(false);
      expect(driven.checked).toBe(false);
      harness.mechanism.activeObjService.updateSelectedObj(sealed.seal);
      driven.action();
      expect(harness.mechanism.sealedStructures()[0].seal.input).toBe(true);
      expect(row(harness.builder.build(sealed.seal, noHandlers), 'Driven Input')!.checked).toBe(
        true
      );
    });
  });

  it('lets a joint at either end ground, attach and change type', () => {
    const sealed = cylinder();
    const model = harness.builder.build(sealed.mountA, noHandlers);
    for (const label of ['Grounded', 'Link', 'Cylinder']) {
      expect(row(model, label)!.disabled, label).toBe(false);
    }
    // A block on an end joint is a carriage, which is how a boom is drawn.
    expect(typeOption(model, 'pin-in-slot').refusal).toBeUndefined();
    expect(labels(model)).toContain('Delete Joint');
  });

  describe('each member', () => {
    it('offers no Attach group, no drive and no display shape (S13)', () => {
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
    });

    it('holds its own length and the whole part’s angle (decision S5)', () => {
      const sealed = cylinder();
      const on = (member: Link, label: string) =>
        row(harness.builder.build(member, noHandlers), label)!;
      expect(on(sealed.barrel, 'Fixed Length').hint).toBeTruthy();
      expect(on(sealed.barrel, 'Fixed Angle').hint).toBeTruthy();

      on(sealed.barrel, 'Fixed Angle').action();
      // The angle is the part's: fixed from the barrel, it reads fixed on the
      // rod, which is a thing `holdOf`'s one value cannot say.
      expect(on(sealed.barrel, 'Fixed Angle').checked).toBe(true);
      expect(on(sealed.rod, 'Fixed Angle').checked).toBe(true);

      // And its own length is a second, independent tick on the same card.
      on(sealed.rod, 'Fixed Length').action();
      expect(on(sealed.rod, 'Fixed Length').checked).toBe(true);
      expect(on(sealed.rod, 'Fixed Angle').checked).toBe(true);
      expect(on(sealed.barrel, 'Fixed Length').checked).toBe(false);
    });

    it('refuses both padlocks while the part is locked', () => {
      const sealed = cylinder();
      harness.mechanism.toggleLock(sealed.rod);
      const model = harness.builder.build(sealed.barrel, noHandlers);
      expect(row(model, 'Fixed Length')!.disabled).toBe(true);
      expect(row(model, 'Fixed Angle')!.disabled).toBe(true);
      expect(model.header?.lock?.locked).toBe(true);
    });
  });

  it('never names the hidden joint of a body welded to a barrel mount', () => {
    // The body's *id* holds N, the joint the drawing never shows. It was headed
    // `Link AA1D`, subtitled "Joints A, A1, D" and offered under that name in
    // the delete cascade of every joint on it.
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
    const hidden = harness.mechanism.sealedStructures()[0].inner.id;
    expect(body.id).toContain(hidden);

    const header = harness.builder.build(body, noHandlers).header!;
    expect(header.title).not.toContain(hidden);
    expect(header.subtitle).not.toContain(hidden);
    const takes = rowStarting(harness.builder.build(tip, noHandlers), 'Delete Joint');
    expect(takes.detail).toBeDefined();
    expect(takes.detail).not.toContain(hidden);
    expect(
      rowStarting(harness.builder.build(body, noHandlers), 'Delete Link').detail ?? ''
    ).not.toContain(hidden);
  });

  describe('the counts a reader can check against the screen (D14)', () => {
    it('counts the seal and never the end the part derives', () => {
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
      expect(rowStarting(model, 'Delete Entire').hint).toMatch(/^3\b/);
    });

    it('leaves Lock All counting the marks it sets that anyone can see', () => {
      const sealed = cylinder();
      harness.mechanism.setAllLocks(true);
      const grid = harness.builder.build('grid', noHandlers);
      expect(row(grid, 'Unlock All')!.hint).toMatch(/^3\b/);
      expect(row(grid, 'Lock All')!.disabled).toBe(true);
      // The derived end is marked with the rest -- unlocking one joint has to
      // free exactly that joint -- it is simply not counted.
      expect((sealed.inner as RealJoint).locked).toBe(true);
    });
  });

  describe('Place in Slot menu row', () => {
    it('is offered on a joint when another eligible link exists and invokes the handler', () => {
      const parts = fourBar(harness.mechanism);
      const placeInSlot = vi.fn();
      const item = row(
        harness.builder.build(parts.a, { ...noHandlers, placeInSlot }),
        'Place in Slot'
      )!;
      expect(item.disabled).toBe(false);
      item.action();
      expect(placeInSlot).toHaveBeenCalledWith(parts.a);
    });

    it('is refused, as the model refuses it, with no other link or on a locked joint', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 2 * S, 0);
      harness.mechanism.joints = [a, b];
      harness.mechanism.links = [new RealLink('AB', [a, b], 1, 1)];
      harness.mechanism.forces = [];
      wireGraph(harness.mechanism);
      const said = () =>
        refusePlaceInSlot(
          a,
          harness.mechanism.links,
          harness.mechanism.sealedStructures(),
          a.locked
        );
      const placeInSlot = () => row(harness.builder.build(a, noHandlers), 'Place in Slot')!;

      expect(placeInSlot().disabled).toBe(true);
      expect(placeInSlot().refusal).toEqual(said());

      const c = new RevJoint('C', 0, 2 * S);
      const d = new RevJoint('D', 2 * S, 2 * S);
      harness.mechanism.joints.push(c, d);
      harness.mechanism.links.push(new RealLink('CD', [c, d], 1, 1));
      wireGraph(harness.mechanism);
      a.locked = true;

      expect(placeInSlot().disabled).toBe(true);
      expect(placeInSlot().refusal).toEqual(said());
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
