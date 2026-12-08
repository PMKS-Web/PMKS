import type { BuildAction } from './tutorial-lessons/builds';

export const GUIDED_INPUT_SPEED = 20;
export const ALTERNATE_GUIDED_INPUT_SPEED = 25;

export interface TutorialHint {
  text: string;
  svgIcon?: string;
  glyph?: string;
  iconLabel?: string;
}

export interface TutorialChrome {
  touch?: boolean;
  sheetPanel?: boolean;
  multiSelect?: string;
}

export function openMenu(touch = false): string {
  return touch ? 'Press and hold' : 'Right-click';
}

export function menuHint(touch: boolean, target: string, action: string): TutorialHint {
  return {
    text: `${openMenu(touch)} ${target} and ${action}.`,
    glyph: touch ? 'touch_app' : 'mouse',
  };
}

export function linkPlacementHints(
  { touch = false, sheetPanel = false }: TutorialChrome,
  joint?: string
): TutorialHint[] {
  const place = touch ? 'tap' : 'left-click';
  const edit = sheetPanel ? 'the Edit panel at the bottom' : 'the Edit panel';
  if (joint) {
    return [
      {
        ...menuHint(touch, joint, `choose Link under Attach, then ${place} to place the new end`),
        svgIcon: 'new_link',
        iconLabel: 'Link',
      },
      {
        text: `Select ${joint}, choose Link under Attach in ${edit}, then place the new end.`,
        svgIcon: 'new_link',
        iconLabel: 'Link',
      },
    ];
  }
  return [
    {
      ...menuHint(touch, 'the grid', `choose Link under Add, then ${place} to place the other end`),
      svgIcon: 'new_link',
      iconLabel: 'Link',
    },
    {
      text: `In ${edit}, choose Link under Add, then ${touch ? 'tap' : 'click'} two points on the grid.`,
      svgIcon: 'new_link',
      iconLabel: 'Link',
    },
  ];
}

export function jointControlHints(
  touch: boolean,
  target: string,
  action: string,
  svgIcon: string,
  iconLabel: string
): TutorialHint[] {
  return [
    { ...menuHint(touch, target, action), svgIcon, iconLabel },
    { text: `Select ${target}, then ${action} in the Edit panel.`, svgIcon, iconLabel },
  ];
}

export function buildActionHints(
  action: BuildAction,
  chrome: TutorialChrome,
  label: string,
  icon: string,
  fromBar?: boolean
): TutorialHint[] {
  const touch = chrome.touch ?? false;
  switch (action) {
    case 'bar':
    case 'attach':
      return linkPlacementHints(chrome, action === 'attach' ? 'the joint' : undefined);
    case 'ground':
      return jointControlHints(touch, 'each joint', 'turn on Grounded', icon, 'Grounded');
    case 'input':
      return [
        ...jointControlHints(touch, 'the joint', 'turn on Driven Input', icon, 'Driven Input'),
        {
          text: `In the Edit panel, enter ${GUIDED_INPUT_SPEED} for Input Speed (${ALTERNATE_GUIDED_INPUT_SPEED} if it already shows ${GUIDED_INPUT_SPEED}), then press Enter.`,
          glyph: 'speed',
        },
      ];
    case 'weld':
    case 'slider':
    case 'prismatic':
      return jointControlHints(touch, 'the joint', `set Joint Type to ${label}`, icon, label);
    case 'slot':
      return [{ text: 'Drag the joint onto the link between its ends.', glyph: 'open_with' }];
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
            menu,
            {
              text: 'Select the joint, choose Cylinder under Attach in the Edit panel, then place the barrel end.',
              svgIcon: icon,
              iconLabel: 'Cylinder',
            },
          ];
    }
  }
}
