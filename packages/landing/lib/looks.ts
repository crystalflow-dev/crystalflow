import type { ThemeOverrides } from '@crystalflow/react';

/** The ways the themes section restyles one builder, each through a prop of WorkflowBuilder. */
export type Look = {
  id: 'light' | 'dark' | 'theme' | 'nodes';
  label: string;
  /** the prop as it is written on WorkflowBuilder */
  code: string;
  theme: 'light' | 'dark';
  /** the colours of a theme of the page's own, laid over the built-in theme named above */
  colors?: ThemeOverrides;
  /** true when the nodes are drawn by the page's own component */
  ownNodes: boolean;
};

/**
 * A theme that is neither built-in one: warm paper, brown ink and a rust accent.
 * Only colours the builder draws are set, so each one is a visible change.
 */
export const paperColors: ThemeOverrides = {
  background: { primary: '#fbf6ec', secondary: '#f3ead9', tertiary: '#eadfc9' },
  text: { primary: '#2b2118', secondary: '#6b5a48' },
  border: { primary: '#d9c8ab', secondary: '#e6d9c1' },
  button: { primary: '#a8400c' },
  canvas: { background: '#f7efe0', grid: '#cdb994' },
  node: { background: '#fffaf0', border: '#c9743a' },
  reactflow: { edge: '#c9743a', handle: '#a8400c' },
};

export const looks: Look[] = [
  {
    id: 'light',
    label: 'Light',
    code: '<WorkflowBuilder theme="light" />',
    theme: 'light',
    ownNodes: false,
  },
  {
    id: 'dark',
    label: 'Dark',
    code: '<WorkflowBuilder theme="dark" />',
    theme: 'dark',
    ownNodes: false,
  },
  {
    id: 'theme',
    label: 'Your theme',
    code: "<WorkflowBuilder theme={createTheme('light', myColors)} />",
    theme: 'light',
    colors: paperColors,
    ownNodes: false,
  },
  {
    id: 'nodes',
    label: 'Your nodes',
    code: '<WorkflowBuilder renderNodeContent={MyNode} />',
    theme: 'light',
    ownNodes: true,
  },
];
