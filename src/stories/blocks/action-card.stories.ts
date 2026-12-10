import type { Meta, StoryObj } from '@storybook/angular-vite';
import { ActionCardComponent } from '../../app/component/BLOCKS/action-card/action-card.component';
import { atWidth } from '../support/frame';

const meta: Meta = {
  title: 'Actions/Action Card',
  component: ActionCardComponent,
  tags: ['autodocs'],
  decorators: [atWidth(320)],
};

export default meta;
type Story = StoryObj;

export const Icon: Story = {
  args: {
    label: 'Export Data',
    description: 'Save the motion for a report.',
    icon: 'download',
  },
};

export const Featured: Story = {
  args: {
    label: 'Open the Mechanism Library',
    description: 'Explore worked mechanisms.',
    icon: 'apps',
    featured: true,
  },
};

export const Preview: Story = {
  args: {
    label: 'Four-Bar',
    description: 'Turn a crank to swing a rocker between two fixed pivots.',
  },
  render: (args) => ({
    props: args,
    template: `
      <action-card [label]="label" [description]="description" [preview]="true">
        <svg actionPreview viewBox="0 0 40 30" aria-hidden="true">
          <rect x="6" y="12" width="28" height="6" rx="3" fill="var(--brand-pale)" />
        </svg>
        <small>6 steps · Start Here</small>
      </action-card>
    `,
  }),
};
