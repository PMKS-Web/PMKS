import type { BuildStep } from './tutorial-lessons/builds';

export const GUIDED_INPUT_SPEED = 20;

export interface TutorialHint {
  text: string;
  svgIcon?: string;
  iconLabel?: string;
}

export interface TutorialChrome {
  touch?: boolean;
  sheetPanel?: boolean;
  multiSelect?: string;
  inputSpeed?: { value: number; unit: string };
}

export function openMenu(touch = false): string {
  return touch ? 'Press and hold' : 'Right-click';
}

export function menuHint(touch: boolean, target: string, action: string): TutorialHint {
  return {
    text: `${openMenu(touch)} ${target} and ${action}.`,
  };
}

export function linkPlacementDirections(
  { touch = false, sheetPanel = false }: TutorialChrome,
  joint?: string
): TutorialHint[] {
  const place = touch ? 'tap' : 'left-click';
  const edit = sheetPanel ? 'the Edit panel at the bottom' : 'the Edit panel';
  if (joint) {
    return [
      {
        text: `Select ${joint}, choose Link under Attach in ${edit}, then place the new end.`,
        svgIcon: 'new_link',
        iconLabel: 'Link',
      },
      {
        ...menuHint(touch, joint, `choose Link under Attach, then ${place} to place the new end`),
        svgIcon: 'new_link',
        iconLabel: 'Link',
      },
    ];
  }
  return [
    {
      text: `In ${edit}, choose Link under Add, then ${touch ? 'tap' : 'click'} two points on the grid.`,
      svgIcon: 'new_link',
      iconLabel: 'Link',
    },
    {
      ...menuHint(touch, 'the grid', `choose Link under Add, then ${place} to place the other end`),
      svgIcon: 'new_link',
      iconLabel: 'Link',
    },
  ];
}

export function jointControlDirections(
  touch: boolean,
  target: string,
  action: string,
  svgIcon: string,
  iconLabel: string
): TutorialHint[] {
  return [
    { text: `Select ${target}, then ${action} in the Edit panel.`, svgIcon, iconLabel },
    { ...menuHint(touch, target, action), svgIcon, iconLabel },
  ];
}

export function buildActionDirections(
  { action, fromBar }: BuildStep,
  chrome: TutorialChrome,
  label: string,
  icon: string
): TutorialHint[] {
  const touch = chrome.touch ?? false;
  switch (action) {
    case 'bar':
    case 'attach':
      return linkPlacementDirections(chrome, action === 'attach' ? 'the joint' : undefined);
    case 'ground':
      return [];
    case 'input':
      return jointControlDirections(
        touch,
        'the joint',
        'turn on Driven Input',
        icon,
        'Driven Input'
      );
    case 'weld':
    case 'slider':
    case 'prismatic':
      return jointControlDirections(touch, 'the joint', `set Joint Type to ${label}`, icon, label);
    case 'slot':
      return [];
    case 'cylinder': {
      const command = 'choose Cylinder under Attach';
      const place = touch ? 'tap' : 'left-click';
      const menu = {
        ...menuHint(
          touch,
          fromBar ? 'the middle of the link' : 'the joint',
          `${command}, then ${place} to place the barrel end`
        ),
        svgIcon: icon,
        iconLabel: 'Cylinder',
      };
      return fromBar
        ? [menu]
        : [
            {
              text: 'Select the joint, choose Cylinder under Attach in the Edit panel, then place the barrel end.',
              svgIcon: icon,
              iconLabel: 'Cylinder',
            },
            menu,
          ];
    }
  }
}
