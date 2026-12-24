import { UNTOUCHED_FIELD } from '../../services/keyboard-shortcuts.service';
import { selectAll } from './select-all';

/**
 * Put the reader in a field, on their behalf, with its value ready to replace.
 *
 * Two things follow from the reader not having gone there themselves:
 *
 * - The Enter that pressed the button which led here is still down. Its release
 *   lands on this field, whose blocks take Enter as "done" and blur, so the
 *   first release without a press of its own is dropped.
 * - Until they type, Undo means the edit that brought them here rather than any
 *   typing. `KeyboardShortcutsService` reads the mark this leaves.
 */
export function focusForTyping(field: HTMLInputElement | null): void {
  if (!field) return;
  field.focus();
  selectAll(field);
  field.setAttribute(UNTOUCHED_FIELD, '');

  const firstKey = (event: KeyboardEvent) => {
    if (event.type === 'keyup') event.stopImmediatePropagation();
    field.removeEventListener('keydown', firstKey, true);
    field.removeEventListener('keyup', firstKey, true);
  };
  field.addEventListener('keydown', firstKey, true);
  field.addEventListener('keyup', firstKey, true);

  const touched = () => {
    field.removeAttribute(UNTOUCHED_FIELD);
    field.removeEventListener('input', touched);
    field.removeEventListener('blur', touched);
  };
  field.addEventListener('input', touched);
  field.addEventListener('blur', touched);
}
