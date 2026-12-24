import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DONATION_URL, HelpPanelComponent, ISSUES_URL } from './help-panel.component';
import { NotificationService } from '../../services/notification.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TemplatesComponent } from '../MODALS/templates/templates.component';
import { RightPanelComponent } from '../right-panel/right-panel.component';

/**
 * The feedback form, against a deploy that cannot send.
 *
 * How the key is found is `MailService`'s, and its spec says how; what this
 * form owes the reader is the right sentence when there is none.
 */
describe('HelpPanelComponent, sending feedback', () => {
  let notifications: { id: string; text: string }[];
  let fetched: string[];

  const answerWith = (body: unknown, ok = true) => {
    globalThis.fetch = ((url: string) => {
      fetched.push(url);
      if (!ok) return Promise.reject(new Error('no such function'));
      return Promise.resolve({ json: () => Promise.resolve(body) } as Response);
    }) as typeof fetch;
  };

  beforeEach(() => {
    notifications = [];
    fetched = [];
    TestBed.configureTestingModule({
      imports: [HelpPanelComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: NotificationService,
          useValue: {
            failure: (id: string, text: string) => notifications.push({ id, text }),
            refusal: (id: string, text: string) => notifications.push({ id, text }),
            success: (id: string, text: string) => notifications.push({ id, text }),
          },
        },
      ],
    });
  });

  it('defines the shared terms used by editing and analysis', () => {
    answerWith({});
    const component = TestBed.createComponent(HelpPanelComponent).componentInstance;
    const terms = component.glossary.map((entry) => entry.term);
    expect(terms).toContain('Mechanism');
    expect(terms).toContain('Linkage');
    expect(terms).toContain('Reference frame');
    expect(terms).toContain('Center of mass');
    // The pair the app most often has to tell apart: a constraint that still
    // allows motion, and a mark that allows none.
    expect(terms).toContain('Fixed length, fixed angle');
    expect(terms).toContain('Lock');
  });

  it('tells the reader the build cannot send, rather than to try again', async () => {
    answerWith({});
    const fixture = TestBed.createComponent(HelpPanelComponent);
    const component = fixture.componentInstance;
    component.commentForm.setValue({
      comment: 'The gear will not retract.',
      email: '',
      response: false,
      diagnostics: false,
      project: false,
    });
    await component.sendCommentEmail();

    expect(notifications.length).toBe(1);
    const [only] = notifications;
    expect(only.id).toBe('feedback.no-key');
    // The way out is an address, not a retry: nothing about this clears with
    // time, so "try again later" would be an instruction that cannot work.
    expect(only.text).toContain('help@pmksplus.com');
    expect(only.text).not.toContain('try again');
    // And the button is released, or the form is dead until the drawer closes.
    expect(component.sendingEmail).toBe(false);
  });

  const opening = (press: (panel: HelpPanelComponent) => void): unknown[][] => {
    answerWith({});
    const opened: unknown[][] = [];
    const realOpen = window.open;
    window.open = ((...args: unknown[]) => {
      opened.push(args);
      return null;
    }) as typeof window.open;
    try {
      press(TestBed.createComponent(HelpPanelComponent).componentInstance);
    } finally {
      window.open = realOpen;
    }
    return opened;
  };

  it('opens the donation page in a new tab, cut off from this one', () => {
    expect(opening((panel) => panel.gotoDonate())).toEqual([[DONATION_URL, '_blank', 'noopener']]);
    expect(DONATION_URL).toBe('https://ko-fi.com/pmksapp');
  });

  it('sends a reader with a bug to the reported issues, not the repository front page', () => {
    expect(opening((panel) => panel.gotoIssues())).toEqual([[ISSUES_URL, '_blank', 'noopener']]);
    expect(ISSUES_URL).toBe('https://github.com/PMKS-Web/PMKS/issues');
  });
});

/** Help first, feedback second, and out of the way of what it opens (#454). */
describe('HelpPanelComponent, in the drawer', () => {
  function openHelp() {
    TestBed.configureTestingModule({ imports: [NoopAnimationsModule, RightPanelComponent] });
    RightPanelComponent.openTab = 3;
    RightPanelComponent.isOpen = true;
    const fixture = TestBed.createComponent(RightPanelComponent);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const press = (name: string) => {
      [...page.querySelectorAll<HTMLButtonElement>('app-help-panel button-block button')]
        .find((one) => one.textContent?.includes(name))!
        .click();
      fixture.detectChanges();
    };
    return { page, press };
  }

  afterEach(() => {
    TestBed.inject(TutorialLessonsService).hide();
    RightPanelComponent.isOpen = false;
    RightPanelComponent.openTab = 0;
    vi.restoreAllMocks();
  });

  it('opens on Quick Start, with every other section folded', () => {
    const { page } = openHelp();
    const sections = [...page.querySelectorAll('app-help-panel .panel-header__toggle')].map(
      (one) => [
        one.querySelector('.panel-header__title')?.textContent,
        one.getAttribute('aria-expanded'),
      ]
    );
    expect(sections).toEqual([
      ['Quick Start', 'true'],
      ['Glossary', 'false'],
      ['Keyboard Shortcuts', 'false'],
      ['Send Feedback', 'false'],
      ['Privacy', 'false'],
      ['Donate', 'false'],
    ]);
    const quickStart = page.querySelector('app-help-panel collapsible-subsection .panel-content')!;
    expect(
      [...quickStart.querySelectorAll('button')].map((one) => one.textContent?.trim())
    ).toEqual([expect.stringContaining('Tutorials'), expect.stringContaining('Mechanism Library')]);
    // Buttons only: the written steps were tried, and taken out again.
    expect(quickStart.querySelector('ol, ul, li')).toBeNull();
  });

  it('gives the drawer over to the tutorials', () => {
    const { page, press } = openHelp();
    press('Tutorials');
    expect(RightPanelComponent.isOpen).toBe(false);
    expect(TestBed.inject(TutorialLessonsService).visible()).toBe(true);
    expect(page.querySelector('app-tutorial-lessons')).not.toBeNull();
  });

  it('shuts before the Mechanism Library opens', () => {
    const { press } = openHelp();
    const opened = vi.spyOn(TemplatesComponent, 'openIn').mockReturnValue(undefined as never);
    press('Mechanism Library');
    expect(RightPanelComponent.isOpen).toBe(false);
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
