import { Injectable, inject, signal } from '@angular/core';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { BackgroundImage, BackgroundImageService } from './background-image.service';
import { MechanismService, PausedPlaybackPose } from './mechanism.service';
import { SaveHistoryService } from './save-history.service';
import { SettingsService } from './settings.service';
import { SynthesisBuilderService } from './synthesis/synthesis-builder.service';
import { SynthesisSolutionService } from './synthesis/synthesis-solution.service';
import { UrlProcessorService } from './url-processor.service';
import { SvgGridService } from './svg-grid.service';
import { ActiveObjService } from './active-obj.service';

interface OriginalDrawing {
  url: string;
  backdrop: BackgroundImage | null;
  mode: TabID;
  pose: PausedPlaybackPose;
}

@Injectable({ providedIn: 'root' })
export class TutorialWorkspaceService {
  private readonly mechanism = inject(MechanismService);
  private readonly history = inject(SaveHistoryService);
  private readonly background = inject(BackgroundImageService);
  private readonly tabs = inject(SelectedTabService);
  private readonly design = inject(SynthesisBuilderService);
  private readonly solution = inject(SynthesisSolutionService);
  private readonly settings = inject(SettingsService);
  private readonly url = inject(UrlProcessorService);
  private readonly grid = inject(SvgGridService);
  private readonly selection = inject(ActiveObjService);
  private original?: OriginalDrawing;
  private readonly practicing = signal(false);
  readonly active = this.practicing.asReadonly();

  begin(): void {
    if (this.original) return;
    this.original = {
      pose: this.mechanism.capturePausedPose(),
      mode: this.tabs.getCurrentTab(),
      backdrop: this.background.image(),
      url: this.history.beginPractice(),
    };
    this.practicing.set(true);
    this.clearPractice();
  }

  clearPractice(): void {
    this.mechanism.rewindToStart();
    this.settings.animating.next(false);
    this.tabs.setTab(TabID.EDIT);
    this.mechanism.forgetSessionPreferences();
    this.background.remove();
    this.design.clearDesign();
    this.solution.invalidate();
    this.mechanism.deleteAll();
    this.selection.updateSelectedObj(null);
    if (this.history.currentEntry() === undefined) this.history.save();
  }

  get hasPracticeWork(): boolean {
    return this.mechanism.joints.length > 0 || this.design.hasDesign() || !!this.background.image();
  }

  finish(keep: boolean): void {
    const original = this.original;
    if (!original) return;
    this.mechanism.rewindToStart();
    this.settings.animating.next(false);
    this.solution.setPhase(this.solution.currentPhase());
    if (!keep) {
      this.background.remove();
      this.url.updateFromURL(original.url, true, true);
      this.background.image.set(original.backdrop);
      this.tabs.setTab(original.mode);
      this.mechanism.restorePausedPose(original.pose);
      this.grid.scaleToFitLinkage();
    }
    this.history.finishPractice(keep);
    this.original = undefined;
    this.practicing.set(false);
  }
}
