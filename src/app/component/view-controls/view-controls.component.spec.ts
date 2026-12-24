import { TestBed } from '@angular/core/testing';
import { SettingsService } from '../../services/settings.service';
import { ViewControlsComponent } from './view-controls.component';

describe('ViewControlsComponent, the G key', () => {
  const press = (target: EventTarget = window) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'g', bubbles: true, cancelable: true })
    );

  function mount() {
    TestBed.configureTestingModule({ imports: [ViewControlsComponent] });
    TestBed.createComponent(ViewControlsComponent);
    const snap = TestBed.inject(SettingsService).isSnapToGrid;
    snap.next(false);
    return snap;
  }

  afterEach(() => localStorage.removeItem('snapToGrid'));

  it('switches Snap to Grid on and off, and remembers it as the button does', () => {
    const snap = mount();
    press();
    expect(snap.value).toBe(true);
    expect(localStorage.getItem('snapToGrid')).toBe('true');
    press();
    expect(snap.value).toBe(false);
    expect(localStorage.getItem('snapToGrid')).toBe('false');
  });

  it('leaves a G typed into a field to the field', () => {
    const snap = mount();
    const field = document.createElement('input');
    document.body.appendChild(field);
    press(field);
    expect(snap.value).toBe(false);
    field.remove();
  });
});
