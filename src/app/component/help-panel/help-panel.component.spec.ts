// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { DONATION_URL, HelpPanelComponent, ISSUES_URL } from './help-panel.component';
import { NotificationService } from '../../services/notification.service';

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

  // In a new tab, cut off from this one. A bug goes to the reported issues,
  // not the repository front page, and the repository moved once already.
  it.each([
    ['gotoDonate', DONATION_URL, 'https://ko-fi.com/pmksapp'],
    ['gotoIssues', ISSUES_URL, 'https://github.com/PMKS-Web/PMKS/issues'],
  ] as const)('%s opens %s', (press, url, expected) => {
    expect(url).toBe(expected);
    expect(opening((panel) => panel[press]())).toEqual([[url, '_blank', 'noopener']]);
  });
});
