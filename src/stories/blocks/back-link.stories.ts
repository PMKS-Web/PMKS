import type { Meta, StoryObj } from '@storybook/angular-vite';
import { BackLinkComponent } from '../../app/component/BLOCKS/back-link/back-link.component';
import { atWidth } from '../support/frame';

/**
 * `back-link`: the way out of a sub-view, named for where it goes, standing
 * above the sub-view's title.
 *
 * Three of these disagreed. The Synthesis panel and Suggest a Mechanism had a
 * gray arrow with no words beside their titles, whose destination lived only
 * in an aria-label; the mechanism panel had this blue "← All Mechanisms" link.
 * The link won because it says where it goes before it is pressed.
 *
 * Not for a step inside a wizard: the export dialog's footer Back is a step,
 * not a place, and stays a button beside Next.
 */
const meta: Meta = {
  title: 'Actions/Back Link',
  component: BackLinkComponent,
  tags: ['autodocs'],
  decorators: [atWidth(250)],
  args: { label: 'All Mechanisms', disabled: false },
  render: (args) => ({
    props: args,
    template: `<back-link [label]="label" [disabled]="disabled"></back-link>`,
  }),
};

export default meta;
type Story = StoryObj;

export const Default: Story = {};

/** Grayed while the view cannot be left: Suggest a Mechanism while it is sending. */
export const Disabled: Story = { args: { label: 'Mechanism Library', disabled: true } };

/** Above the title it leaves, which keeps its own line. */
export const AboveATitle: Story = {
  render: () => ({
    template: `
      <div style="padding: 10px 15px; background: var(--surface)">
        <back-link label="Synthesis"></back-link>
        <div style="font-size: 16px; font-weight: 500; color: var(--text-strong)">Motion Synthesis</div>
        <div style="font-size: 12px; color: var(--text-secondary)">four-bar · 1 solution</div>
      </div>
    `,
  }),
};
