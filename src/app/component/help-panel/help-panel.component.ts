import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroupDirective,
  FormsModule,
  NgForm,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { AnalyticsService } from '../../services/analytics.service';
import { HELP_ADDRESS, MailService, NO_MAIL_KEY } from '../../services/mail.service';
import { NotificationService } from '../../services/notification.service';
import { UrlGenerationService } from '../../services/url-generation.service';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { CollapsibleSubsectionComponent } from '../BLOCKS/collapsible-subsection/collapsible-subsection.component';
import { PanelSectionComponent } from '../BLOCKS/panel-section/panel-section.component';
import { TitleBlock } from '../BLOCKS/title/title.component';
import { KeyboardShortcutsService } from '../../services/keyboard-shortcuts.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialService } from '../../services/tutorial.service';
import { ViewportService } from '../../services/viewport.service';
import { TemplatesComponent } from '../MODALS/templates/templates.component';

/** Error when invalid control is dirty, touched, or submitted. */
/** Where the Help drawer's Donate button goes; `.github/FUNDING.yml` names the same page. */
/** The public issue list, so a reader can check whether a bug is already known. */
export const ISSUES_URL = 'https://github.com/PMKS-Web/PMKS/issues';

export const DONATION_URL = 'https://ko-fi.com/pmksapp';

export class MyErrorStateMatcher implements ErrorStateMatcher {
  isErrorState(control: FormControl | null, form: FormGroupDirective | NgForm | null): boolean {
    const isSubmitted = form && form.submitted;
    return !!(control && control.invalid && (control.dirty || control.touched || isSubmitted));
  }
}

/**
 * The Help drawer: one card with a section per subject, like Settings.
 *
 * It used to be two cards stacked in the drawer, each with a title of its own,
 * so the drawer had two accent bars and two headings competing with the one
 * that names it. A drawer is one thing; the subjects inside it are sections.
 */
@Component({
  selector: 'app-help-panel',
  templateUrl: './help-panel.component.html',
  styleUrls: ['./help-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    PanelSectionComponent,
    TitleBlock,
    CollapsibleSubsectionComponent,
    ButtonComponent,
    FormsModule,
    ReactiveFormsModule,
    MatCheckbox,
  ],
})
export class HelpPanelComponent {
  readonly shortcuts = inject(KeyboardShortcutsService);
  private fb = inject(FormBuilder);
  private notify = inject(NotificationService);
  private analytics = inject(AnalyticsService);
  private urlGenerationService = inject(UrlGenerationService);
  private mail = inject(MailService);

  private viewport = inject(ViewportService);
  private tutorial = inject(TutorialService);
  private tutorialEntry = inject(TutorialEntryService);
  private dialog = inject(MatDialog);

  /**
   * The reader is being sent somewhere else, so the drawer should shut.
   *
   * Asked for rather than done: the drawer imports this page, and importing it
   * back to close it would put the two on an import cycle.
   */
  readonly leaving = output<void>();

  sendingEmail = false;

  /** The whole workflow in four steps, in the words of the controls that do each. */
  protected get quickStart(): { name: string; how: string }[] {
    const press = this.viewport.isTouch() ? 'Press and hold on' : 'Right-click';
    return [
      { name: 'Draw Links', how: `${press} the grid and choose Link.` },
      {
        name: 'Ground and Add Input',
        how: 'Select a joint, then turn on Grounded or press Add Input.',
      },
      {
        name: 'Attach Force',
        how: `${press} a link and choose Force. Only Force Analysis needs one.`,
      },
      { name: 'Analyze', how: 'Press Play, then open Kinematic or Force Analysis.' },
    ];
  }

  /** The catalog opens in this same drawer, so Help makes room for it first (#407). */
  protected openTutorials(): void {
    this.leaving.emit();
    this.tutorialEntry.browse();
  }

  protected openLibrary(): void {
    this.leaving.emit();
    // As from the project menu: a finished lesson's card has nothing left to say.
    if (this.tutorial.done) this.tutorial.finish();
    TemplatesComponent.openIn(this.dialog);
  }

  /** The vocabulary used across the editor, analyses, and exports. */
  readonly glossary = [
    {
      term: 'Mechanism',
      meaning: 'A connected assembly PMKS solves as one motion with one driven input.',
    },
    {
      term: 'Linkage',
      meaning: 'A system of rigid links joined together. A drawing can contain several mechanisms.',
    },
    { term: 'Link', meaning: 'A rigid body that keeps the joints on it a fixed distance apart.' },
    { term: 'Joint', meaning: 'A connection where links rotate or slide relative to one another.' },
    { term: 'Grounded', meaning: 'Fixed to the stationary reference frame.' },
    { term: 'Driven input', meaning: 'The joint or slider whose motion advances the mechanism.' },
    {
      term: 'Start pose',
      meaning: 'The position treated as time zero for animation and analysis.',
    },
    {
      term: 'Degrees of freedom',
      meaning:
        'The independent motions available. PMKS solves one degree of freedom per mechanism.',
    },
    {
      term: 'Tracer point',
      meaning: 'A point carried by one link whose path can be drawn over a full cycle.',
    },
    {
      term: 'Reference frame',
      meaning: 'The coordinate system used for a force: fixed to the grid or moving with its link.',
    },
    { term: 'Center of mass', meaning: 'The balance point used for a link’s weight and inertia.' },
    {
      term: 'Static force analysis',
      meaning: 'Balances each pose without motion-related inertia forces.',
    },
    {
      term: 'In-motion force analysis',
      meaning: 'Includes the inertia produced by the moving parts.',
    },
    {
      term: 'Fixed length, fixed angle',
      meaning:
        'Keeps a link’s length or angle the same while you edit it. Turn it off with the ' +
        'padlock beside the field.',
    },
    {
      term: 'Lock',
      meaning:
        'Keeps a joint, link, or force where it is while you edit. Unlike a fixed length or ' +
        'angle, it allows no movement at all.',
    },
    {
      term: 'Toggle',
      meaning: 'A pose where a small input movement can produce very large output rates or forces.',
    },
    {
      term: 'Revolutions per minute (RPM)',
      meaning: 'The rotational speed unit used for a driven pin.',
    },
  ];

  commentForm = this.fb.group({
    comment: ['', Validators.required],
    email: ['', Validators.email],
    response: [false],
    diagnostics: [true],
    project: [true],
  });

  matcher = new MyErrorStateMatcher();

  // Arrows, because `button-block` takes the handler as a value and calls it
  // bare: as ordinary methods these arrived with no `this`, and the two that
  // open a link logged their analytics event off the end of an undefined
  // service -- after the tab had already opened, which is why it looked fine.
  readonly gotoIssues = (): void => {
    window.open(ISSUES_URL, '_blank', 'noopener');
    this.analytics.track('help_link_click', { destination: 'issues' });
  };

  // A plain link rather than Ko-fi's embeddable widget, which would load its
  // scripts and cookies into an app that otherwise stores nothing anywhere.
  readonly gotoDonate = (): void => {
    window.open(DONATION_URL, '_blank', 'noopener');
    this.analytics.track('help_link_click', { destination: 'donate' });
  };

  readonly sendCommentEmail = async (): Promise<void> => {
    this.sendingEmail = true;
    if (this.commentForm.invalid) {
      this.notify.refusal('feedback.incomplete', 'Fill in the form before sending it.');
      this.sendingEmail = false;
      return;
    }

    const browserInfo = this.commentForm.value.diagnostics
      ? this.mail.diagnostics()
      : 'User did not allow diagnostics';

    let projectURL = 'User did not leave a project URL';
    if (this.commentForm.value.project) {
      projectURL = this.urlGenerationService.generateFullUrl();
    }

    const params = {
      to_email: HELP_ADDRESS,
      message: this.commentForm.value.comment
        ? this.commentForm.value.comment
        : 'User did not leave a comment',
      email: this.commentForm.value.email
        ? this.commentForm.value.email
        : 'User did not leave an email and does not want a response',
      diagnostic: browserInfo,
      project: projectURL,
    };

    try {
      const outcome = await this.mail.send('template_kfwdx5c', params);
      if (outcome === 'no-key') {
        this.notify.failure('feedback.no-key', NO_MAIL_KEY);
        return;
      }
      this.notify.success('feedback.sent', 'Message sent. Thank you for your feedback!');
      this.commentForm.reset();
    } catch (error: unknown) {
      console.log(error);
      this.notify.failure(
        'feedback.send-failed',
        `Message failed to send. Please try again later or contact us directly at ${HELP_ADDRESS}`
      );
    } finally {
      this.sendingEmail = false;
    }
  };
}
