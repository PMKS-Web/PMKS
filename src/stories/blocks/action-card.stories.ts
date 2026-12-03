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

export const Thumbnail: Story = {
  args: {
    label: 'Build a Four-Bar',
    description: 'Turn a crank to swing a rocker between two fixed pivots.',
    thumbnail: 'assets/tutorial/four-bar.png',
  },
  render: (args) => ({
    props: args,
    template: `
      <action-card [label]="label" [description]="description" [thumbnail]="thumbnail">
        <small>5 steps · Start Here</small>
      </action-card>
    `,
  }),
};
