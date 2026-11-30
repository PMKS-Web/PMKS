import {
  DOCUMENT,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { TutorialConstructionService } from '../../services/tutorial-construction.service';
import { SvgGridService } from '../../services/svg-grid.service';
import { RealJoint } from '../../model/joint';
import { LessonCue } from '../../model/tutorial-lessons/lesson';
import { TabID } from '../../selected-tab.service';
import { TutorialDemonstrationService } from '../../services/tutorial-demonstration.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { freeCanvasRect, Rect } from '../../services/view-framing';

const CONTROLS: Record<string, string> = {
  'synthesis-kind':
    '#synthesisPanel .kindCard--on, #synthesisPanel [aria-label="End-effector Link length"]',
  'position-fields': '#synthesisPanel .poseRow',
  generate:
    '#synthesisPanel [data-tutorial-control="generate"], #synthesisPanel [data-tutorial-control="solution"]',
  insert: '#synthesisPanel [data-tutorial-control="insert"]',
  'synthesis-preview': '#synthesisPanel .transport',
  candidates: '#synthesisPanel .gallery .card--sel, #synthesisPanel .transport',
  assembly: '#synthesisPanel [data-tutorial-control="assembly"]',
  requirements: '#synthesisPanel [titleLabel="Requirements"] .panel-header',
  'input-link': '#synthesisPanel [aria-label="Add Input Link"]',
  'link-settings': 'app-edit-panel hold-field-block',
  'length-hold': 'app-edit-panel [data-hold-toggle="length"]',
  'joint-type': 'app-edit-panel [data-tutorial-control="joint-type"]',
  'slider-angle': 'app-edit-panel [data-tutorial-control="slider-angle"]',
  'add-force':
    'app-edit-panel [data-tutorial-control="add-force"] button[aria-label="Add Force"], app-edit-panel [data-tutorial-control="add-force"]',
  'force-settings': 'app-edit-panel [data-tutorial-control="force-settings"]',
  'mass-settings': 'app-edit-panel [titleLabel="Mass Settings"]',
  'input-settings': 'app-edit-panel [titleLabel="Input Settings"]',
  kinematics: '[aria-label^="Kinematic Analysis"]',
  'force-analysis': '[aria-label^="Force Analysis"]',
  'force-types': '[aria-label="Force analysis type"]',
  'joint-graphs': 'app-analysis-panel .graphHeader',
  'input-torque': 'app-analysis-panel [data-tutorial-control="input-torque"] .graphHeader',
  rotation: 'app-analysis-panel [aria-label="Link kinematics"]',
  vectors: 'app-analysis-panel .drawingSwitches',
  play: 'app-playback-bar .playButton',
  scrubber: 'app-playback-bar .trackWell',
  rewind: 'app-playback-bar .stopButton',
  export: 'button[aria-label="Export Data"]',
  edit: 'button[aria-label="Edit"]',
};

const MODE_CONTROLS = ['synthesis-kind', 'edit', 'kinematics', 'force-analysis'] as const;
const GUIDED_CUES = ['edit', 'edit', 'edit', 'kinematics', 'play'] as const;

@Component({
  selector: 'app-tutorial-spotlight',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #control class="spotlight spotlightControl" aria-hidden="true"></div>
    <div #part class="spotlight spotlightPart" aria-hidden="true"></div>
    <div #starter class="starterLink" aria-hidden="true">
      <span></span><span></span>
      <small #starterLabel></small>
    </div>
  `,
  styleUrl: './tutorial-spotlight.component.scss',
})
export class TutorialSpotlightComponent {
  private readonly document = inject(DOCUMENT);
  private readonly lessons = inject(TutorialLessonsService);
  private readonly construction = inject(TutorialConstructionService);
  private readonly grid = inject(SvgGridService);
  private readonly guided = inject(TutorialService);
  private readonly demonstration = inject(TutorialDemonstrationService);
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private readonly control = viewChild.required<ElementRef<HTMLElement>>('control');
  private readonly part = viewChild.required<ElementRef<HTMLElement>>('part');
  private readonly starter = viewChild.required<ElementRef<HTMLElement>>('starter');
  private readonly starterLabel = viewChild.required<ElementRef<HTMLElement>>('starterLabel');
  private frame = 0;
  private previousCue?: LessonCue;
  private previousReveal = 0;
  private pendingControl?: string;
  private expandGraph = false;

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.follow()));
    this.destroy.onDestroy(() => cancelAnimationFrame(this.frame));
  }

  private follow(): void {
    const page = this.lessons.current();
    const exercise = page.kind === 'lesson' ? page : undefined;
    const guided = this.guided.isRunning() && !this.guided.done;
    const step = this.guided.viewedStep;
    const cue = exercise?.lesson.steps[exercise.step].cue;
    const mode = cue?.mode ?? exercise?.mode.id;
    const reveal = this.demonstration.reveal();
    if (cue !== this.previousCue || reveal !== this.previousReveal) {
      this.pendingControl = cue?.control;
      this.expandGraph =
        reveal !== this.previousReveal &&
        (cue?.control === 'input-torque' || cue?.control === 'joint-graphs');
      this.previousCue = cue;
      this.previousReveal = reveal;
    }
    this.revealControl();
    const buildStep =
      page.kind === 'build'
        ? page.build.steps.find((step) => !this.construction.satisfied(step))
        : undefined;
    const point =
      page.kind === 'build' && buildStep
        ? this.construction.target(page.build, buildStep)
        : undefined;
    const pixel = point && this.grid.modelToScreen(point);
    const control =
      page.kind === 'mode'
        ? this.areaRect(page.area, page.mode.id)
        : cue
          ? (this.controlRect(cue.control) ?? this.controlRect(MODE_CONTROLS[mode!]))
          : guided
            ? this.controlRect(GUIDED_CUES[step - 1])
            : undefined;
    const part = pixel
      ? new DOMRect(pixel.x - 12, pixel.y - 12, 24, 24)
      : cue
        ? this.partRect(cue, mode!)
        : undefined;
    const starter =
      (guided && step === 1) || (cue?.control === 'synthesis-kind' && !part)
        ? this.starterRect()
        : undefined;
    if (starter) {
      const label = guided ? 'Place your first link here' : 'End-effector link';
      const text = this.starterLabel().nativeElement;
      if (text.textContent !== label) text.textContent = label;
    }
    draw(this.control().nativeElement, control, 4);
    draw(this.part().nativeElement, part, 7);
    draw(this.starter().nativeElement, starter, 0);
    this.frame = requestAnimationFrame(() => this.follow());
  }

  private areaRect(area: 'panel' | 'grid', mode: TabID): Rect | undefined {
    if (area === 'panel') {
      return (
        visibleRect(this.document, 'app-left-tabs .sheetHandle, app-left-tabs .panel') ??
        this.controlRect(MODE_CONTROLS[mode])
      );
    }
    const canvas = this.document.getElementById('canvas');
    if (!canvas) return undefined;
    const box = freeCanvasRect(canvas);
    return {
      x: box.x + 12,
      y: box.y + 12,
      width: Math.max(0, box.width - 24),
      height: Math.max(0, box.height - 24),
    };
  }

  private revealControl(): void {
    if (!this.pendingControl) return;
    const selector = CONTROLS[this.pendingControl];
    const control = selector && this.document.querySelector<HTMLElement>(selector);
    if (!control || !control.getClientRects().length) return;
    if (this.expandGraph && control.getAttribute('aria-expanded') === 'false') control.click();
    control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.pendingControl = undefined;
  }

  private controlRect(control: string): DOMRect | undefined {
    const selector = CONTROLS[control];
    return selector ? visibleRect(this.document, selector) : undefined;
  }

  private partRect(cue: LessonCue, mode: TabID): DOMRect | undefined {
    const part = this.demonstration.part(cue.part);
    if (part) {
      const id = part instanceof RealJoint ? 'joint_' + part.id : part.id;
      return visibleRect(this.document, `#canvas [id="${CSS.escape(id)}"]`, true);
    }
    if (mode === TabID.SYNTHESIZE) {
      return visibleRect(this.document, '#canvas .synthPreviewJoint, #canvas .synthPosePin', true);
    }
    return undefined;
  }

  private starterRect(): Rect | undefined {
    const canvas = this.document.querySelector<SVGSVGElement>('#canvas');
    if (!canvas) return undefined;
    const free = freeCanvasRect(canvas);
    const width = Math.min(126, free.width * 0.55);
    return {
      x: free.x + (free.width - width) / 2,
      y: free.y + free.height * 0.49,
      width,
      height: 24,
    };
  }
}

function visibleRect(document: Document, selector: string, center = false): DOMRect | undefined {
  for (const node of document.querySelectorAll(selector)) {
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || getComputedStyle(node).visibility === 'hidden') continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit || (!node.contains(hit) && !(center && hit.closest('#canvas')))) continue;
    return center && Math.max(box.width, box.height) > 84
      ? new DOMRect(x - 15, y - 15, 30, 30)
      : box;
  }
  return undefined;
}

function draw(mark: HTMLElement, rect: Rect | undefined, pad: number): void {
  mark.hidden = !rect;
  if (!rect) return;
  const transform = `translate(${Math.round(rect.x - pad)}px, ${Math.round(rect.y - pad)}px)`;
  const width = `${Math.round(rect.width + 2 * pad)}px`;
  const height = `${Math.round(rect.height + 2 * pad)}px`;
  if (mark.style.transform !== transform) mark.style.transform = transform;
  if (mark.style.width !== width) mark.style.width = width;
  if (mark.style.height !== height) mark.style.height = height;
}
