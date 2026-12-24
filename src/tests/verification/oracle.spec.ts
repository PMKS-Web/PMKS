// joint.ts first: see the import-cycle note in test-utils/verification/fixture.ts.
import '../../app/model/joint';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { publishedCases } from '../../test-utils/oracle/published-cases';
import { decodeDrawing, solvedDrawing } from '../../test-utils/machine-facts/drawing';
import { bodiesUnder } from '../../app/model/link';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { partitionMechanisms } from '../../app/model/mechanism/mechanism-partition';
import {
  exportPartition,
  inputOf,
  OracleProblem,
  solverUnit,
} from '../../test-utils/oracle/export-problem';
import { siFactors } from '../../test-utils/oracle/si-units';
import { pmksSamples } from '../../test-utils/oracle/pmks-samples';
import {
  compareMachine,
  CONDITIONING_LIMIT,
  judge,
  oneSided,
  ORDER,
  solvedFrames,
  Verdict,
} from '../../test-utils/oracle/compare-oracle';
import { compareForces, forceBudget } from '../../test-utils/oracle/compare-oracle-forces';
import {
  oracleSourceSha256,
  readReference,
  REPOSITORY_ROOT,
  sha256,
} from '../../test-utils/oracle/reference';
import { PROBLEMS_DIR, REFERENCES_DIR } from '../../test-utils/oracle/published-problems';
import {
  Exclusion,
  ORACLE_EXCLUSIONS,
  ORACLE_FRAME_EXCLUSIONS,
} from '../../test-data/oracle/manifest';

// Every published machine, solved by PMKS and by the numerical oracle
// (oracle/, on Exudyn), compared sample by sample on the driver's grid.
// docs/numerical-oracle-plan.md is the contract; `npm run oracle` regenerates
// the references this reads.

const problemsDir = `${REPOSITORY_ROOT}/${PROBLEMS_DIR}`;
const referencesDir = `${REPOSITORY_ROOT}/${REFERENCES_DIR}`;

function currentOracleSource(): string {
  const pkg = `${REPOSITORY_ROOT}/oracle/pmks_oracle`;
  const files = readdirSync(pkg)
    .filter((name) => name.endsWith('.py'))
    .map((name) => ({ name, bytes: readFileSync(`${pkg}/${name}`) }));
  return oracleSourceSha256(files, readFileSync(`${REPOSITORY_ROOT}/oracle/uv.lock`));
}

interface Machine {
  problem: OracleProblem;
  payload: string;
  index: number;
}

/** Worst relative length drift of any rigid body over a machine's solved cycle. */
function worstStretch(mechanism: Mechanism): number {
  const at = mechanism.joints[0].map((joint) => joint.id);
  let worst = 0;
  for (const body of bodiesUnder(mechanism.links[0])) {
    for (let a = 0; a < body.joints.length; a++) {
      for (const b of body.joints.slice(a + 1)) {
        const p0 = body.joints[a];
        const drawn = Math.hypot(p0.x - b.x, p0.y - b.y);
        const i = at.indexOf(p0.id);
        const j = at.indexOf(b.id);
        if (i < 0 || j < 0) continue;
        for (const frame of mechanism.joints) {
          const now = Math.hypot(frame[i].x - frame[j].x, frame[i].y - frame[j].y);
          worst = Math.max(worst, Math.abs(now - drawn) / Math.max(drawn, 1e-9));
        }
      }
    }
  }
  return worst;
}

function machines(): Machine[] {
  return publishedCases().flatMap((published) => {
    const { target, settings } = decodeDrawing(published.payload);
    const partitions = partitionMechanisms(target.joints, target.links, target.forces).mechanisms;
    return partitions.map((partition, index) => ({
      problem: exportPartition(published.id, published.title, partition, settings),
      payload: published.payload,
      index,
    }));
  });
}

const all = machines();
const exclusionsFor = (id: string): Exclusion[] =>
  ORACLE_EXCLUSIONS.filter((exclusion) => exclusion.problem === id);

/** What became of each machine, for the coverage report. */
const outcome = new Map<string, string>();
/** What failed, per machine, for the artifact: a spec's own message truncates a long list. */
const failed = new Map<string, string[]>();
const tally: Record<Verdict, number> = { pass: 0, fail: 0, 'ill-conditioned': 0, undefined: 0 };
const forceTally = { pass: 0, fail: 0, 'ill-conditioned': 0, undefined: 0 };
/** Machine-modes compared on their forces, split by whether the oracle finds any force at all. */
// Machine-modes whose forces were compared, by whether they carry any, and
// those the manifest leaves out entirely, which are not counted as compared.
const forceCoverage = { loaded: 0, unloaded: 0, excluded: 0 };
let excludedSamples = 0;
/** The largest error that passed, per method and order: the measurement the budgets rest on. */
const worstPassing = new Map<string, { error: number; problem: string; part: string; k: number }>();

describe('numerical oracle', () => {
  describe('references', () => {
    it('are one per problem, none missing and none left over', () => {
      const references = readdirSync(referencesDir).filter((n) => n.endsWith('.reference.json'));
      const problems = readdirSync(problemsDir).filter((n) => n.endsWith('.problem.json'));
      expect(references.map((n) => n.replace('.reference.json', '')).sort()).toEqual(
        problems.map((n) => n.replace('.problem.json', '')).sort()
      );
    });

    it('were solved from the problems and the oracle that are checked in', () => {
      const source = currentOracleSource();
      for (const name of readdirSync(problemsDir).filter((n) => n.endsWith('.problem.json'))) {
        const id = name.replace('.problem.json', '');
        const reference = readReference(`${referencesDir}/${id}.reference.json`);
        const text = readFileSync(`${problemsDir}/${name}`, 'utf8');
        expect(reference.problemSha256, `${id} is stale: run \`npm run oracle\``).toBe(
          sha256(text)
        );
        expect(
          reference.generator.sourceSha256,
          `${id}: the oracle changed; run \`npm run oracle\``
        ).toBe(source);
      }
    });

    it('name only machines that exist, and every disagreement names its issue', () => {
      const ids = new Set(all.map((m) => m.problem.id));
      for (const exclusion of ORACLE_EXCLUSIONS) {
        expect(ids.has(exclusion.problem), `${exclusion.problem} is not a published machine`).toBe(
          true
        );
        if (exclusion.kind === 'disagreement') {
          expect(exclusion.issue, exclusion.problem).toMatch(
            /^https:\/\/github\.com\/.+\/issues\/\d+$/
          );
        }
      }
      for (const exclusion of ORACLE_FRAME_EXCLUSIONS) {
        if (exclusion.kind === 'disagreement') {
          expect(exclusion.issue, exclusion.frames).toMatch(
            /^https:\/\/github\.com\/.+\/issues\/\d+$/
          );
        }
      }
    });
  });

  describe('every published machine', () => {
    // Keep only the current drawing's solve in memory so multi-machine drawings
    // share one solve across their adjacent tests without retaining all 235
    // solved cycles in heap at once.
    let cachedPayload: string | undefined;
    let cachedSolved: ReturnType<typeof solvedDrawing> | undefined;
    let runningCount = 0;

    const solvedFor = (payload: string) => {
      if (cachedPayload !== payload || !cachedSolved) {
        cachedPayload = payload;
        cachedSolved = solvedDrawing(payload, 'degree');
      }
      return cachedSolved;
    };

    afterAll(() => {
      cachedPayload = undefined;
      cachedSolved = undefined;
    });

    for (const machine of all) {
      const { problem } = machine;
      it(problem.id, () => {
        const solved = solvedFor(machine.payload);
        const partition = solved.partitions[machine.index];
        const mechanism = solved.mechanisms[machine.index];
        const settings = solved.settings;
        // Every rigid body keeps its drawn shape at every solved sample, even
        // for machines excluded from or unsupported by the Exudyn oracle.
        if (mechanism.isMechanismValid()) {
          runningCount++;
          expect(mechanism.joints.length, 'solved frames').toBeGreaterThan(1);
          expect(worstStretch(mechanism), 'rigid body stretch').toBeLessThan(1e-5);
        }
        const exclusions = exclusionsFor(problem.id);
        // A part an entry names is matched against joints and bodies alike,
        // so a name that is both would leave out more than the entry means.
        const jointIds = new Set(problem.joints.map((joint) => joint.id));
        const bodyIds = new Set(problem.bodies.map((body) => body.id));
        const ambiguous = exclusions.flatMap((e) =>
          e.what === 'runs' || !e.what.parts
            ? []
            : e.what.parts.filter((part) => jointIds.has(part) && bodyIds.has(part))
        );
        expect(ambiguous, 'manifest parts that name both a joint and a body').toEqual([]);
        if (exclusions.some((e) => e.what === 'runs')) {
          outcome.set(problem.id, `excluded: ${exclusions.find((e) => e.what === 'runs')!.kind}`);
          return;
        }
        if (problem.unsupported.length > 0) {
          outcome.set(problem.id, 'excluded: unsupported by the exporter');
          return;
        }
        const path = `${referencesDir}/${problem.id}.reference.json`;
        expect(existsSync(path), 'run `npm run oracle`').toBe(true);
        const reference = readReference(path);
        const sweep = reference.sweep;
        const oracleRuns = !!sweep && (sweep.closesAfterTurns !== null || sweep.kMax > sweep.kMin);
        const input = inputOf(partition);
        expect(mechanism.isMechanismValid(), 'PMKS runs it').toBe(oracleRuns);
        if (!oracleRuns || !input || !sweep) {
          outcome.set(problem.id, 'verified: neither runs');
          return;
        }

        const everyFrame = pmksSamples(
          mechanism,
          input.id,
          sweep.step,
          siFactors(solverUnit(settings)).meters
        );
        // Where PMKS travels is read off every frame; what its poses are, only
        // off the frames it solved (`solvedFrames`).
        const travel = compareMachine(problem, reference, everyFrame);
        const samples = solvedFrames(problem, everyFrame);
        const comparison = compareMachine(problem, reference, samples);
        expect(travel.offGrid, 'PMKS samples off the oracle grid').toEqual([]);
        if (sweep.closesAfterTurns) {
          const perTurn = Math.round((2 * Math.PI) / sweep.step);
          expect(mechanism.joints.length - 1, 'PMKS closes after the same turns').toBe(
            perTurn * sweep.closesAfterTurns
          );
        } else {
          // PMKS reverses at the last sample it can solve; the oracle's refined
          // toggle lies within the next step.
          expect(travel.outOfRange, 'PMKS ran past the toggle').toEqual([]);
          expect(travel.range.pmks, 'PMKS reverses where the oracle finds the toggle').toEqual(
            travel.range.oracle
          );
        }
        // Nothing passes by not being compared: every stored sample is reached,
        // every part the oracle reports is reported back, and every quantity
        // the oracle has at a sample PMKS has too, unless the manifest leaves
        // it out. Reaching is read off every frame: a decoded drawing PMKS did
        // not solve (`solvedFrames`) still stands at its k.
        const leftOut = (quantity: string, part: string, k: number): boolean =>
          exclusions.some(
            (e) =>
              e.what !== 'runs' &&
              e.what.quantities.includes(quantity as never) &&
              (!e.what.parts || e.what.parts.includes(part)) &&
              (!e.what.samples || e.what.samples.includes(k))
          );
        expect(travel.unvisited, 'oracle samples PMKS never reached').toEqual([]);
        expect(comparison.compared, 'samples compared').toBeGreaterThan(0);
        expect(comparison.unreported, 'parts PMKS never reports').toEqual([]);
        const missing = comparison.missing
          .filter((m) => !leftOut(m.quantity, m.part, m.k))
          .map((m) => `${m.quantity} of ${m.part} at k=${m.k}`);
        expect(missing.slice(0, 10), 'quantities PMKS left blank').toEqual([]);
        const ends = sweep.closesAfterTurns ? undefined : [sweep.kMin, sweep.kMax];
        const lastFrame = mechanism.joints.length - 1;
        const failures: string[] = [];
        for (const d of comparison.deviations) {
          if (leftOut(d.quantity, d.part, d.k)) {
            excludedSamples++;
            continue;
          }
          const verdict = judge(d, ends, lastFrame);
          tally[verdict]++;
          if (verdict === 'pass') {
            const key = `${d.method}/${['pose', 'rate', 'acceleration'][ORDER[d.quantity]]}`;
            if ((worstPassing.get(key)?.error ?? -1) < d.error) {
              worstPassing.set(key, { error: d.error, problem: problem.id, part: d.part, k: d.k });
            }
          }
          if (verdict === 'fail' && failures.length < 10) {
            failures.push(
              `${d.quantity} (${d.method}) of ${d.part} at k=${d.k}: ${d.error.toExponential(2)} of scale`
            );
          }
        }
        if (failures.length) failed.set(problem.id, failures);
        expect(failures, 'outside budget').toEqual([]);

        // Forces, in both modes: static (loads and gravity) and dynamic.
        const forceFailures: string[] = [];
        for (const mode of ['static', 'dynamic'] as const) {
          const forces = compareForces(problem, reference, mechanism, samples, mode);
          // A force's part is `joint/body`, a body or a joint; an entry's
          // parts name bodies or joints, and leave out every force on them.
          // With no part or sample, the question is whether the whole mode is
          // left out, which only an entry scoped to neither can say.
          const leftOut = (quantity: string, part?: string, k?: number): boolean =>
            exclusions.some(
              (e) =>
                e.what !== 'runs' &&
                e.what.quantities.includes(quantity as never) &&
                (!e.what.modes || e.what.modes.includes(mode)) &&
                (!e.what.parts ||
                  (part !== undefined &&
                    e.what.parts.some((p) => part === p || part.split('/').includes(p)))) &&
                (!e.what.samples || (k !== undefined && e.what.samples.includes(k)))
            );
          if (leftOut('reaction') && leftOut('bodyTotal') && leftOut('effort')) {
            excludedSamples += forces.deviations.length;
            forceCoverage.excluded++;
            continue;
          }
          forceCoverage[forces.forceScale === 0 ? 'unloaded' : 'loaded']++;
          // A singular pose is PMKS's to refuse; a well-conditioned one is not.
          for (const frame of forces.unsolved) {
            if (frame.condition > CONDITIONING_LIMIT) continue;
            forceFailures.push(`${mode}: PMKS did not solve k=${frame.k}: ${frame.status}`);
          }
          for (const what of forces.missing) {
            if (!leftOut(what.quantity, what.part))
              forceFailures.push(`${mode}: PMKS reports no ${what.quantity} ${what.part}`);
          }
          for (const d of forces.deviations) {
            if (leftOut(d.quantity, d.part, d.k)) {
              excludedSamples++;
              continue;
            }
            if (d.condition > CONDITIONING_LIMIT) {
              forceTally['ill-conditioned']++;
              continue;
            }
            // Differenced accelerations are undefined within a sample of a
            // reversal and at the first and last frames (`judge`), and so is
            // any inertia resting on them.
            if (
              d.inertia === 'differenced' &&
              (oneSided(d.frame, lastFrame) || ends?.some((end) => Math.abs(d.k - end) <= 1))
            ) {
              forceTally.undefined++;
              continue;
            }
            const pass = d.error <= forceBudget(d);
            forceTally[pass ? 'pass' : 'fail']++;
            const key =
              d.inertia === 'differenced'
                ? `${mode}/${d.quantity} (differenced inertia)`
                : `${mode}/${d.quantity}`;
            if (pass && (worstPassing.get(key)?.error ?? -1) < d.error) {
              worstPassing.set(key, { error: d.error, problem: problem.id, part: d.part, k: d.k });
            }
            if (!pass && forceFailures.length < 10) {
              forceFailures.push(
                `${mode} ${d.quantity} ${d.part} at k=${d.k}: ${d.error.toExponential(2)} of scale`
              );
            }
          }
        }
        if (forceFailures.length) failed.set(problem.id, forceFailures);
        expect(forceFailures, 'forces').toEqual([]);
        outcome.set(problem.id, exclusions.length ? 'verified, in part' : 'verified');
      });
    }

    it('solves enough published machines for the rigidity sweep to mean something', () => {
      expect(runningCount).toBeGreaterThan(150);
    });
  });

  afterAll(() => {
    const counts: Record<string, number> = {};
    for (const value of outcome.values()) counts[value] = (counts[value] ?? 0) + 1;
    const dir = `${REPOSITORY_ROOT}/artifacts/oracle`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      `${dir}/coverage.json`,
      JSON.stringify(
        {
          machines: counts,
          samples: { ...tally, excluded: excludedSamples },
          forceSamples: forceTally,
          forceCoverage,
          worstPassing: Object.fromEntries(worstPassing),
          outcome: Object.fromEntries(outcome),
          failed: Object.fromEntries(failed),
        },
        null,
        1
      )
    );
  });
});
