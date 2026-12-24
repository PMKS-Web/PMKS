import { DestroyRef, Injectable, NgZone, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, Subject, map } from 'rxjs';

/**
 * Everything a key can ask for. The string is the shortcut's identity: the
 * registry below names it, the component that owns the action listens for it,
 * and a tooltip asks for its keys by it.
 */
export type ShortcutId =
  | 'mode.synthesis'
  | 'mode.edit'
  | 'mode.kinematic'
  | 'mode.force'
  | 'playback.toggle'
  | 'playback.stop'
  | 'playback.back'
  | 'playback.forward'
  | 'playback.speed'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.reset'
  | 'view.centerOfMass'
  | 'view.jointIds'
  | 'view.paths'
  | 'view.snapToGrid'
  | 'edit.lock'
  | 'edit.deselect'
  | 'edit.delete'
  | 'edit.nudgeLeft'
  | 'edit.nudgeRight'
  | 'edit.nudgeUp'
  | 'edit.nudgeDown'
  | 'history.undo'
  | 'history.redo'
  | 'app.settings'
  | 'app.help';

export interface Shortcut {
  id: ShortcutId;
  /** The heading this falls under wherever the whole set is listed. */
  section: 'Modes' | 'Animation' | 'View' | 'Editing' | 'General';
  /** What pressing it does, in the same words the control it doubles uses. */
  label: string;
  /** The keys as a reader should see them, already in this platform's signs. */
  keys: string;
  /** `event.key` values that fire it, lowercased. */
  match: string[];
  /** Whether Ctrl (or Command) has to be down. Undefined means "must not be". */
  meta?: boolean;
  /**
   * Matched, but not given a row of its own where the set is listed.
   *
   * Four arrow keys are four shortcuts to the dispatcher and one line to a
   * reader, so three of the four hide behind the row that names all of them.
   */
  hidden?: boolean;
}

/**
 * A key that changes what a gesture does while it is held, rather than doing
 * something by itself.
 *
 * Not a `Shortcut`: nothing is dispatched for it. The canvas and the fields
 * read the key off the pointer event they are already handling, so the table
 * only says what holding it does, for the list that teaches the keys.
 */
export interface ModifierKey {
  id: string;
  /** What the gesture does with the key held, in the words of the control. */
  label: string;
  /** The key and the gesture, as a reader should see them. */
  keys: string;
}

/** A shortcut, with the keystroke that asked for it. */
export interface ShortcutPress {
  id: ShortcutId;
  event: KeyboardEvent;
}

/** What the three arrow shortcuts after the first repeat. */
const NUDGE = {
  section: 'Editing',
  label: 'Nudge selection',
  keys: '← → ↑ ↓',
  hidden: true,
} as const;

/** Each arrow's two meanings. Left and right have somewhere to fall back to. */
const ARROWS: Record<string, { nudge: ShortcutId; playback?: ShortcutId }> = {
  arrowleft: { nudge: 'edit.nudgeLeft', playback: 'playback.back' },
  arrowright: { nudge: 'edit.nudgeRight', playback: 'playback.forward' },
  arrowup: { nudge: 'edit.nudgeUp' },
  arrowdown: { nudge: 'edit.nudgeDown' },
};

/** Command on a Mac, Ctrl everywhere else -- shown the way the platform writes it. */
function onAMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/**
 * The keys, and what they ask for.
 *
 * One table, because a shortcut has to be two things at once and they must not
 * drift: the key that fires it, and the hint on the control it doubles. A
 * hint written into a template by hand is a hint nobody updates when the key
 * moves -- so nothing here is written twice, and a control asks for its own
 * hint by id.
 *
 * The actions are deliberately *not* here. They belong to the components that
 * already own them, with the guards those components already apply -- a mode
 * that is not ready opens its setup drawer rather than switching, and a
 * transport with nothing to play stays put. A service reaching past them to do
 * the work itself would have to repeat every one of those rules.
 */
/** Each glyph a shortcut is drawn with, as a screen reader should say it. */
const SPOKEN_KEYS: Record<string, string> = {
  '⌘': 'Command',
  Ctrl: 'Control',
  '⇧': 'Shift',
  '+': 'Plus',
  '−': 'Minus',
  '←': 'Left arrow',
  '→': 'Right arrow',
  '↑': 'Up arrow',
  '↓': 'Down arrow',
  ',': 'Comma',
  '?': 'Question mark',
  Esc: 'Escape',
};

const SPOKEN_GLYPH = /⌘|Ctrl|⇧|\+|−|←|→|↑|↓|,|\?|Esc/g;

@Injectable({ providedIn: 'root' })
export class KeyboardShortcutsService {
  private zone = inject(NgZone);
  private dialog = inject(MatDialog);
  private readonly presses = new Subject<ShortcutPress>();

  /** Fires when a shortcut's keys are pressed anywhere outside a text field. */
  readonly pressed: Observable<ShortcutId> = this.presses.pipe(map((press) => press.id));

  /**
   * The same presses, carrying the keystroke.
   *
   * For the actions whose *size* depends on a modifier rather than their
   * identity: a nudge is the same action held coarse, not a second shortcut.
   */
  readonly pressedKeys: Observable<ShortcutPress> = this.presses.asObservable();

  /**
   * Whether an arrow would move something on the canvas right now.
   *
   * The arrows mean two things -- step a frame, or nudge what is selected --
   * and one keystroke can only be one shortcut, so the choice has to be made
   * here. What it may not do is make it *itself*: whether a selection can be
   * moved is a question with a long answer that the canvas already owns, so
   * the canvas hands that answer over and this only asks.
   */
  private arrowsNudge: () => boolean = () => false;

  whenArrowsNudge(predicate: () => boolean): void {
    this.arrowsNudge = predicate;
  }

  private readonly mod = onAMac() ? '⌘' : 'Ctrl';
  /** The same key by its two names: Option on a Mac, Alt on every keyboard else. */
  readonly alt = onAMac() ? 'Option' : 'Alt';

  readonly shortcuts: Shortcut[] = [
    { id: 'mode.synthesis', section: 'Modes', label: 'Synthesis', keys: '1', match: ['1'] },
    { id: 'mode.edit', section: 'Modes', label: 'Edit', keys: '2', match: ['2'] },
    {
      id: 'mode.kinematic',
      section: 'Modes',
      label: 'Kinematic Analysis',
      keys: '3',
      match: ['3'],
    },
    { id: 'mode.force', section: 'Modes', label: 'Force Analysis', keys: '4', match: ['4'] },

    {
      id: 'playback.toggle',
      section: 'Animation',
      label: 'Play or pause',
      keys: 'Space',
      match: [' ', 'spacebar'],
    },
    {
      id: 'playback.stop',
      section: 'Animation',
      label: 'Stop and return to start',
      keys: 'R',
      match: ['r'],
    },
    {
      id: 'playback.back',
      section: 'Animation',
      label: 'Step back one frame',
      keys: '←',
      match: ['arrowleft'],
    },
    {
      id: 'playback.forward',
      section: 'Animation',
      label: 'Step forward one frame',
      keys: '→',
      match: ['arrowright'],
    },
    {
      id: 'playback.speed',
      section: 'Animation',
      label: 'Cycle animation speed',
      keys: 'S',
      match: ['s'],
    },

    { id: 'view.zoomIn', section: 'View', label: 'Zoom in', keys: '+', match: ['+', '='] },
    { id: 'view.zoomOut', section: 'View', label: 'Zoom out', keys: '−', match: ['-', '_'] },
    { id: 'view.reset', section: 'View', label: 'Fit to view', keys: '0', match: ['0'] },
    {
      id: 'view.centerOfMass',
      section: 'View',
      label: 'Toggle center of mass',
      keys: 'M',
      match: ['m'],
    },
    {
      id: 'view.jointIds',
      section: 'View',
      label: 'Toggle joint and force names',
      keys: 'L',
      match: ['l'],
    },
    { id: 'view.paths', section: 'View', label: 'Toggle traced paths', keys: 'P', match: ['p'] },
    {
      id: 'view.snapToGrid',
      section: 'View',
      label: 'Toggle Snap to Grid',
      // G for grid: S already cycles the animation speed.
      keys: 'G',
      match: ['g'],
    },

    {
      id: 'edit.lock',
      section: 'Editing',
      label: 'Lock or unlock selection',
      keys: 'K',
      match: ['k'],
    },
    {
      id: 'edit.deselect',
      section: 'Editing',
      label: 'Deselect',
      keys: 'Esc',
      match: ['escape', 'esc'],
    },
    {
      id: 'edit.delete',
      section: 'Editing',
      label: 'Delete selection',
      // Backspace as well as Delete: a MacBook has one key here and it sends
      // Backspace, so Delete alone left the shortcut unreachable on the
      // keyboard it is printed on.
      keys: 'Delete',
      match: ['delete', 'backspace'],
    },
    {
      id: 'edit.nudgeLeft',
      section: 'Editing',
      label: 'Nudge selection',
      keys: '← → ↑ ↓',
      match: ['arrowleft'],
    },
    { id: 'edit.nudgeRight', ...NUDGE, match: ['arrowright'] },
    { id: 'edit.nudgeUp', ...NUDGE, match: ['arrowup'] },
    { id: 'edit.nudgeDown', ...NUDGE, match: ['arrowdown'] },
    {
      id: 'history.undo',
      section: 'Editing',
      label: 'Undo',
      keys: `${this.mod}Z`,
      match: ['z'],
      meta: true,
    },
    {
      id: 'history.redo',
      section: 'Editing',
      label: 'Redo',
      keys: `${this.mod}⇧Z`,
      match: ['y'],
      meta: true,
    },
    {
      id: 'app.settings',
      section: 'General',
      label: 'Settings',
      // The key every application puts preferences on, minus the modifier:
      // nothing on this canvas is typed, so the plain comma is free.
      keys: ',',
      match: [','],
    },
    {
      id: 'app.help',
      section: 'General',
      label: 'Help and shortcuts',
      keys: '?',
      // The character, not the keystroke that makes it: which key and which
      // modifiers produce a question mark is a matter of layout, and asking
      // for Shift and the US layout's slash left it unreachable on the rest.
      match: ['?'],
    },
  ];

  /**
   * The keys that change a gesture while held.
   *
   * Each row is read where the gesture is handled -- `altKey` in the canvas's
   * pointer handlers, the platform's additive key in
   * `isAdditiveSelectionGesture` -- so a change to one of those is a change to
   * its row here.
   */
  readonly modifiers: ModifierKey[] = [
    {
      id: 'select.add',
      label: 'Add to or remove from the selection',
      keys: `${this.mod} + click`,
    },
    {
      id: 'drag.free',
      label:
        'Drag without snapping to grid, guides, or merging joints; a joint on a two-joint link or a force’s arrowhead steps in 15°',
      keys: `${this.alt} + drag`,
    },
    {
      id: 'place.bearing',
      label: 'Snap a new link, cylinder, or force to 15° increments',
      keys: `${this.alt} + click`,
    },
    {
      id: 'nudge.coarse',
      label: 'Nudge in larger steps',
      keys: `${this.alt} + arrows`,
    },
  ];

  /**
   * What a number field does beyond typing a number into it.
   *
   * Nothing on a field shows any of these until it is tried, so the list is
   * where they are found. The drag and its Shift are `NumberDragDirective`'s;
   * the units are `NumberUnitParserService`'s.
   */
  readonly fieldGestures: ModifierKey[] = [
    {
      id: 'field.drag',
      label: 'Drag a field’s label up or down to change its number',
      keys: 'Drag label',
    },
    {
      id: 'field.fine',
      label: 'Drag in steps 10× finer',
      keys: 'Shift + drag',
    },
    {
      id: 'field.units',
      label: 'Type a number with its unit to convert it',
      keys: '2 cm, 0.5 in',
    },
  ];

  constructor() {
    if (typeof window === 'undefined') return;
    // Outside Angular, then back in only when a key actually matches: this
    // listener sees every keystroke in the app, and a change-detection pass
    // per keystroke is a pass per character typed into every field.
    const listener = (event: KeyboardEvent) => this.onKeyDown(event);
    this.zone.runOutsideAngular(() => window.addEventListener('keydown', listener));
    // The app builds this once, but a spec builds one per test, and a listener
    // left behind answers the next test's keystrokes with the last one's state.
    inject(DestroyRef).onDestroy(() => window.removeEventListener('keydown', listener));
  }

  /**
   * Whether a keystroke is this shortcut.
   *
   * The same test the dispatcher uses, exposed for the few places that have to
   * answer a key themselves -- a popover that stops every other shortcut still
   * owes the ones it prints on its own rows.
   */
  matches(id: ShortcutId, event: KeyboardEvent): boolean {
    const found = this.shortcuts.find((one) => one.id === id);
    if (!found) return false;
    const held = event.ctrlKey || event.metaKey;
    return found.match.includes(event.key.toLowerCase()) && !!found.meta === held;
  }

  /** The keys for a control's tooltip, or nothing if it has no shortcut. */
  keysFor(id: ShortcutId): string {
    return this.shortcuts.find((one) => one.id === id)?.keys ?? '';
  }

  /**
   * The same keys in words, for a screen reader. A glyph is not always read:
   * with punctuation turned down, "+" and "−" are skipped, and the description
   * of Zoom In said nothing about which key to press.
   */
  spokenKeysFor(id: ShortcutId): string {
    const spoken = this.keysFor(id).replace(SPOKEN_GLYPH, (glyph) => ` ${SPOKEN_KEYS[glyph]} `);
    return spoken.replace(/\s+/g, ' ').trim();
  }

  /** The whole set, grouped, for the list that teaches them. */
  bySection(): { section: string; shortcuts: Shortcut[] }[] {
    const sections: string[] = [];
    for (const one of this.shortcuts) {
      if (!sections.includes(one.section)) sections.push(one.section);
    }
    return sections.map((section) => ({
      section,
      shortcuts: this.shortcuts.filter((one) => one.section === section && !one.hidden),
    }));
  }

  private onKeyDown(event: KeyboardEvent): void {
    // A key pressed into a text field belongs to that field: Delete means
    // delete a character there, and Undo means undo the typing.
    if (this.typingInAField(event)) return;
    // And Space or Enter on something that answers them itself belongs to it.
    if (this.targetAnswersKey(event)) return;
    // And a key pressed into an open menu belongs to the menu, which answers
    // the arrows by being one.
    if (this.insideAnOpenMenu(event)) return;
    // And a key pressed while something stands over the canvas belongs to that
    // thing, or to nothing. These are the canvas's keys: with the Templates
    // dialog open, Delete was removing the selected joint behind it, out of
    // sight of the reader who pressed it.
    if (this.somethingIsOver()) return;

    const key = event.key.toLowerCase();
    const held = event.ctrlKey || event.metaKey;
    // Redo is Undo's key with Shift, as well as its own -- so it is looked for
    // first, or the plain Undo match would swallow it.
    // The arrows are two shortcuts on one key and are settled before the table
    // is searched, or whichever of the two is listed first would take them all.
    const arrow = !held ? ARROWS[key] : undefined;
    const wanted = arrow
      ? this.arrowsNudge()
        ? arrow.nudge
        : arrow.playback
      : held && key === 'z' && event.shiftKey
        ? 'history.redo'
        : this.shortcuts.find((one) => one.match.includes(key) && !!one.meta === held)?.id;
    // Up and Down mean nothing with no selection to move, so they fall through
    // to whatever the browser does with them rather than being swallowed.
    if (!wanted) return;
    // A shortcut that reached us is a shortcut we are answering: Space would
    // otherwise scroll the page and Command-Z would reach the browser's own.
    event.preventDefault();
    this.zone.run(() => this.presses.next({ id: wanted, event }));
  }

  /**
   * Whether the canvas is covered by a conversation of its own.
   *
   * Only dialogs now. It used to also ask after the intro.js overlay, which
   * dimmed the whole page; the tutorial that replaced it is a drawer page
   * beside the canvas rather than over it, and the shortcuts stay live because
   * the student is meant to be using them on the drawing while it is open.
   */
  private somethingIsOver(): boolean {
    return this.dialog.openDialogs.length > 0;
  }

  /** Whether the keystroke was aimed at somewhere text is being entered. */
  private typingInAField(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    const tag = target.tagName;
    // SELECT as well as the two that take typing: a dropdown answers to the
    // keyboard the whole time it has focus -- letters jump to an option, and
    // the digits that pick a mode here are letters to it.
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  /**
   * Whether the focused thing answers this key by being what it is.
   *
   * A button is activated by Space and by Enter -- that is not a shortcut
   * anybody assigned, it is what a button is. This service answered Space
   * wherever it was pressed and called `preventDefault` on the way, which took
   * that activation away from every button in the app: reachable by keyboard,
   * focusable, outlined, and inert when pressed. Nothing noticed for as long as
   * nobody tried to drive the app without a mouse.
   *
   * Only these two keys, and only for the things that natively consume them, so
   * every other shortcut still works with a button focused.
   */
  private targetAnswersKey(event: KeyboardEvent): boolean {
    if (event.key !== ' ' && event.key !== 'Spacebar' && event.key !== 'Enter') return false;
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
    if (tag === 'A' && target.hasAttribute('href')) return true;
    return target.getAttribute('role') === 'button';
  }

  /**
   * Whether the keystroke was aimed at a menu standing open over the canvas.
   *
   * The same rule as a dialog, and for the same reason: what is over the canvas
   * gets the keys. Walking the items with the arrows is not a shortcut anybody
   * assigned, it is what a menu is, and the CDK moves focus into one as it
   * opens. This service answered the arrows wherever they were pressed -- and a
   * right-click selects what it opened the card on, so Down nudged that joint
   * behind the card while the card closed itself on the shortcut it had fired.
   *
   * Asked of the focused element rather than of any open overlay: a card can
   * stand while focus is elsewhere, and those keys are still the canvas's.
   *
   * Scoped to a CDK menu rather than to `[role="menu"]`, which also matches the
   * phone's visibility drawer (`view-controls.component.html`). That sheet's
   * rows are plain buttons that keep focus after a tap and it stays open until
   * its backdrop is clicked, so the broader selector left every shortcut dead
   * from the moment a row there was tapped -- and it answers no arrow keys, so
   * none of the reasoning above applies to it.
   */
  private insideAnOpenMenu(event: KeyboardEvent): boolean {
    const target = event.target;
    return target instanceof Element && !!target.closest('.cdk-menu');
  }
}
