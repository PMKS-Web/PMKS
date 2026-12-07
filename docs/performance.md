# Performance

> **Status:** Reference. The numbers are from December 2026, on the Running Horse, in a production
> build on an M-series laptop at 60 Hz.

What keeps the app at 60 frames a second on the largest drawing in the library, the rules every
speed-up here has had to follow, and how to measure a stutter before you guess at one.

## The budget

A frame at 60 Hz is 16.7 ms. A gesture that takes longer than that, every pointer move, judders.
A one-off task over about 50 ms, such as a click, a mode switch or a release, reads as a hitch. The
**Running Horse** (forty-five joints) is the upper bound we design for. Anything larger may wait.

`MechanismService.SOLVE_IN_EDIT_UP_TO` is that bound. Up to forty-five joints, a drawing is solved
as it is edited. Past that, the solve waits until the reader opens an analysis mode or presses
Play. The limit was twenty-four until the work below made the horse cheap enough to solve live.

## Exactness: a speed-up never changes an answer

**Every optimization here returns the same bits as the code it replaced, signed zeros included,
for every answer that is kept.** What is saved, undone, exported or analyzed is solved at full
resolution. The one exception is what a gesture draws while the hand is down: the coarse preview
and its trace arrows (below) are approximations by design, and nothing reads them once the hand
comes up. The solvers are checked against MATLAB and Exudyn. A result that is merely "close" would put every
one of those references in doubt. It would also change exported files nobody can now regenerate.
What that has meant in practice:

- **Skipping a zero product** is exact only when the sum starts at `+0` and no input is `-0`. If
  either is broken, `0 * x` can turn a `+0` sum into `-0`. `ForceSolver.zeroSkippingIsExact` checks
  this, and the elimination takes the full path when it fails.
- **A non-finite value goes down the original path.** `Infinity * 0` is `NaN`, and skipping it
  would hide the `NaN`. The sparse elimination returns `'overflowed'` on its first non-finite
  update, and the caller starts again on the full path. `matInverse` and `reduceSkippingZeros`
  fall back the same way.
- **The order of operations does not change.** Floating-point addition is not associative. A
  loop rewritten from `reduce` keeps its order, and a basis visited by its support visits the
  same entries in the same order.

To check a change against this rule, hash every template's solved output before and after the
change, and compare the two hashes. The output to hash is positions, rates, static and dynamic
force frames, and readiness titles. A throwaway Vitest spec that writes the hash to a file is
enough: Vitest swallows `console.log`, so the hash has to go to a file. Tests passing is not this
check. The specs compare to tolerances, so they would pass a changed answer.

## What a gesture costs, and where the work goes

### A drag solves a coarse preview

A drag re-solves the whole cycle at every pointer move. While the pointer is down, a machine of
more than fifteen joints is solved at two degrees a sample. Above thirty joints, it is three. In
an analysis mode the stride is doubled, because each sample there also costs a rate solve (and,
in Force Analysis, a force solve). `MechanismService.previewStride` decides the stride, and
`Mechanism.stride` carries it. When the pointer comes up, `refineAfterGesture` (fired by
`DragStateService.pressEnded`) solves again at full resolution. A commit always solves at full
resolution, so nothing saved, undone or exported ever sees a preview. An export started in the
moment before the refine lands, and a posed edit looking up the start pose it saves, solve at full
resolution first (`MechanismService.solveFullResolution`). A drawing of fifteen joints or fewer is
never coarsened.

When the pointer comes up, the refine runs as a task of its own, after the release's frame. It
is a frame's work on the horse, and the release has its own frame to draw. It does not move
anything on screen, so it does not bump `MechanismService.drawingRevision`. Whatever is worked out
from the drawing as it stands rather than from its cycle (the link names, for one) keys on that
revision and leaves the refine alone.

### Trace arrows follow the hand

A vector trace's arrows are rebuilt on every solve, a drag's included, so they stay on the path
the part now takes. They used to wait for the release, which left them stranded off a path that
followed the hand and then snapped them into place. On a coarse preview they are read off the
solved positions (`differencedVector`) instead of the rate solver, because analytic rates at
every sample on every pointer move cost the horse a frame of their own. They agree with the
solved rates to a few percent, and the release's full-resolution solve brings back the analytic
arrows. A force trace on a preview keeps its last full answer: a reaction at every sample is a
force solve at every sample.

### Rates are worked out between frames, and a plot holds its curve until they are in

A graph and its row's small chart read the rates at every sample of the cycle. On the horse that is
a tenth of a second of solving. Done when a graph opened or a drag ended, it held the page for
that long. Now `AnalysisSampleService.solveKinematicsLater` works the rates out in idle slices,
after every rebuild in every mode (`MechanismService.warmKinematics`), so they are usually in hand
before anything asks. A plot that already shows a curve keeps it until they are
(`MechanismService.kinematicsPending`): on release, the curve from under the hand stays, then the
full-resolution one replaces it. Only plots that read rates wait. A joint's position is read off
the poses. The warm solves the samples in order, the order the row's own read uses, because the
solver's maps carry from one sample to the next. A spec checks that warmed and synchronous answers
are the same to the bit.

`runInIdleSlices` (`services/idle-slices.ts`) is the one way to do this. It runs 6 ms slices outside
the zone, drops the work when it is no longer wanted, and lets one change-detection pass read
the answer at the end.

### Labels are carried, not re-laid, while the hand is down

`CanvasLabelsService.relayIfChanged` re-arranges link names only when what they are drawn from
changes. While the pointer is down and the drawing style is unchanged, every name rides with its
link instead (`carried`). The full arrangement runs again on release. Zoom is deliberately left
out of that check. A zoom mid-hold would otherwise make the hold miss forever.

The arrangement itself searches the joints and the names already placed along x (`AlongX`), so a
candidate is tested only against things that could reach it. The candidates are tried cheapest
first (`bestPlace`), and the answer is the same lexicographic (score, index) argmin the full scan
gave.

### Force readiness is worked out in slices

Whether a drawing is ready for Force Analysis needs a static force solve at every sample. On a
large drawing that is a whole frame or more. `MechanismService.forceSetupIssues` therefore keeps
the previous answer while `workOutForceIssuesLater` solves in 6 ms slices outside Angular's zone.
It publishes once at the end, and abandons the work if the drawing changes first. The surfaces
that only *show* readiness (the mode chip, the setup drawer) read the held list. Anything that
*acts* on readiness asks now: the mode gate (`canAnalyze(tab, true)`), the URL reader, and export
(`forceAnalysisReadyNow`). If you add a caller that makes a decision, use `forceSetupIssuesNow`.

### Change detection that moved nothing should cost nothing

The canvas asks for every body's name tag on every change-detection pass. `NewGridComponent.linkTags`
keeps the last answer against a key of everything a tag reads: the pose, the cycle and the drawing
revisions, the size settings and the zoom, the pointer, and each body's name, inertness and CoM or
length-chip room. A click, a hover or a keystroke in a panel no longer re-places forty names.

Two traps of the same kind:

- **A layout read on every pass** (`clientWidth`, `getBoundingClientRect`) makes the browser lay
  out the whole page on the spot whenever the pass changed something. The tab strip now takes its
  width from the `ResizeObserver` that already watched it. A forced layout that would have
  happened at the end of the frame anyway costs nothing extra; one followed by more writes is laid
  out twice.
- **`FormGroup.addControl` and `enable` re-check the whole group.** The Force Analysis Masses table
  added one field per row that way, quadratic in the rows and a tenth of a second on the horse. It
  now registers them quietly and brings the group up to date once.

## Measuring

Two tools are tracked: `e2e/drag-perf.mjs` times every scenario in `e2e/drag-perf-harness.mjs`
against this machine's baseline, and `e2e/drag-profile.mjs` says where one drag's time goes.
`e2e/README.md` has their commands. The census below was a scratch script in `artifacts/perf/`,
which is gitignored, and is described here so it can be rebuilt. Measure on a **production** build:
a dev build's change detection and unminified checks are three to five times slower, and they
point you at the wrong things. To make a production build you can read profiles from, build with
`optimization.scripts` off and the budgets lifted, then serve it statically.

- **The census** runs each library template through every gesture a reader makes. The gestures
  are load, play, scrub, hover, select, drag, drop, undo, pan, zoom, each mode switch, and click,
  drag and drop in both analysis modes. For each gesture it reports the frame intervals from
  `requestAnimationFrame` (max, p95, frames over 34 and over 50 ms, dropped frames) and the long
  tasks from `PerformanceObserver`. Read the max and the long tasks: a p95 hides the one hitch a
  reader notices.
- **A CPU profile of one gesture.** CDP `Profiler` at a 100 µs interval, folded into self and
  inclusive time per function. Inclusive time, grouped by the app function or the component
  that called it, says where the time goes. Self time says which loop to fix.

Give two numbers for every change, measured the same way: the census row before and after the
change, and the profile of the gesture it fixed.
