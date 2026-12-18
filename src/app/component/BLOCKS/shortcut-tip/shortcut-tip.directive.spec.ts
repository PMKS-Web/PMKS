// @vitest-environment jsdom
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ViewButtonComponent } from '../view-button/view-button.component';
import { ShortcutTipDirective } from './shortcut-tip.directive';

@Component({
  standalone: true,
  imports: [ShortcutTipDirective],
  template: `<button appShortcutTip="Undo" shortcutTipFor="history.undo">u</button>`,
})
class HostComponent {}

describe('the shortcut tooltip', () => {
  it('tells a screen reader the key, and takes the description away with it', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    const ids = (button.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    const said = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    expect(said.trim().length).toBeGreaterThan(0);

    fixture.destroy();
    expect(ids.every((id) => document.getElementById(id) === null)).toBe(true);
  });

  it('is wired onto the view buttons, without the keys written into the sentence', () => {
    // The binding is a property binding, so nothing about it survives into the
    // DOM as an attribute -- the only way to know it is attached is to ask
    // Angular. It was silently missing here once.
    const fixture = TestBed.createComponent(ViewButtonComponent);
    fixture.componentRef.setInput('noun', 'Joint IDs');
    fixture.componentRef.setInput('shortcut', 'view.jointIds');
    fixture.detectChanges();
    const tip = fixture.debugElement.query(By.directive(ShortcutTipDirective));
    expect(tip).not.toBeNull();
    // The key is added beside the prose by the directive, so it lands at the
    // end however long the sentence in front of it grows.
    expect(tip.injector.get(ShortcutTipDirective).appShortcutTip()).not.toContain('(');
  });
});
