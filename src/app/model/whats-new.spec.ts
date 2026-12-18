import { WHATS_NEW } from './whats-new';
import { MOST_MACHINES } from './mechanism/mechanism-partition';
import { TEMPLATE_CARDS } from '../component/MODALS/templates/template-catalog';

describe('WHATS_NEW', () => {
  it('keeps its numbers in step with the app', () => {
    // The notes quote two counts. If either changes, the sentence is wrong.
    const text = WHATS_NEW.map((note) => note.body).join(' ');
    expect(MOST_MACHINES).toBe(4);
    expect(text).toContain('up to four independent mechanisms');
    expect(text).toContain(`${TEMPLATE_CARDS.length}-mechanism library`);
  });
});
