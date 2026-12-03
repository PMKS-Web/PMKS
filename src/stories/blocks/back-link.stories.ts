import type { Meta, StoryObj } from '@storybook/angular-vite';
import { BackLinkComponent } from '../../app/component/BLOCKS/back-link/back-link.component';
import { atWidth } from '../support/frame';

const meta: Meta = {
  title: 'Actions/Back Link',
  component: BackLinkComponent,
  tags: ['autodocs'],
  decorators: [atWidth(300)],
};

export default meta;
type Story = StoryObj;

export const AllMechanisms: Story = {
  render: () => ({ template: '<back-link>All Mechanisms</back-link>' }),
};

export const GuidedBuilds: Story = {
  render: () => ({ template: '<back-link>Guided Builds</back-link>' }),
};
