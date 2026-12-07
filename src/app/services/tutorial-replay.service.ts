import { Injectable, inject } from '@angular/core';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { ActiveObjService } from './active-obj.service';
import { canvasHandle } from './canvas-handle';
import { MechanismService, PausedPlaybackPose } from './mechanism.service';
import { SaveHistoryService } from './save-history.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { UrlGenerationService } from './url-generation.service';
import { UrlProcessorService } from './url-processor.service';

export interface TutorialPose {
  drawing: string;
  pose: PausedPlaybackPose;
}

interface ProjectPose extends TutorialPose {
  card: number;
  frontier: number;
  inputSpeedEntered: boolean;
  selection: ReturnType<ActiveObjService['snapshotPartSelection']>;
  mode: TabID;
}

/** Temporarily put the student on an editable copy of an earlier step. */
@Injectable({ providedIn: 'root' })
export class TutorialReplayService {
  private readonly active = inject(ActiveObjService);
  private readonly mechanism = inject(MechanismService);
  private readonly history = inject(SaveHistoryService);
  private readonly lessons = inject(TutorialLessonsService);
  private readonly tabs = inject(SelectedTabService);
  private readonly urls = inject(UrlGenerationService);
  private readonly processor = inject(UrlProcessorService);

  project?: ProjectPose;

  capture(): TutorialPose {
    return {
      pose: this.mechanism.capturePausedPose(),
      drawing: this.urls.generateUrlQuery(),
    };
  }

  open(snapshot: TutorialPose, card: number, frontier: number, inputSpeedEntered: boolean): void {
    canvasHandle()?.abandonGesture();
    this.project ??= {
      ...this.capture(),
      card,
      frontier,
      inputSpeedEntered,
      selection: this.active.snapshotPartSelection(),
      mode: this.tabs.getCurrentTab(),
    };
    this.lessons.replaying.set(true);
    this.history.beginTutorialReplay(snapshot.drawing);
    this.tabs.setTab(TabID.EDIT);
    this.restore(snapshot);
    this.active.updateSelectedObj(null);
  }

  close(): ProjectPose | undefined {
    const project = this.project;
    if (!project) return;
    canvasHandle()?.abandonGesture();
    try {
      this.tabs.setTab(project.mode);
      this.restore(project);
      this.active.restorePartSelection(
        project.selection,
        this.mechanism.joints,
        this.mechanism.links,
        this.mechanism.forces
      );
      return project;
    } finally {
      this.discard();
    }
  }

  discard(): void {
    this.history.endTutorialReplay();
    this.project = undefined;
    this.lessons.replaying.set(false);
  }

  private restore(snapshot: TutorialPose): void {
    this.processor.updateFromURL(snapshot.drawing, false, true, false, true);
    this.mechanism.restorePausedPose(snapshot.pose);
  }
}
