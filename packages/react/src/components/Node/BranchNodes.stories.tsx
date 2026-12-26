import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReactFlow, ReactFlowProvider, type Edge, type Node } from '@xyflow/react';
import type { PortDefinition } from '@crystalflow/types';
import { CustomNode } from './CustomNode';
import { componentStyles, globalStyles } from '../../styles/cssInJs';
import {
  createTheme,
  customThemeVariables,
  lightTheme,
  themeToCSSVariables,
  type Theme,
} from '../../types/theme';

const nodeTypes = { custom: CustomNode };

const ports = (...labels: string[]): Record<string, PortDefinition> =>
  Object.fromEntries(labels.map((label) => [label, { id: label, label, type: 'any' }]));

interface StoryNodeOptions {
  branching?: boolean;
  color?: string;
  inputs?: string[];
  outputs?: string[];
}

// What convertNodeToReactFlow makes of a node class, written out so the story needs no engine
const storyNode = (
  type: string,
  label: string,
  x: number,
  y: number,
  { branching = false, color, inputs = ['In'], outputs = ['Out'] }: StoryNodeOptions = {}
): Node => ({
  id: type,
  type: 'custom',
  position: { x, y },
  data: { label, type, color, branching, inputs: ports(...inputs), outputs: ports(...outputs) },
});

const rainbow = ['red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet', 'Default'];

const nodes: Node[] = [
  storyNode('orders.load', 'Order', 0, 80, { color: '#2196F3', inputs: [] }),
  storyNode('flow.if', 'If', 300, 40, {
    branching: true,
    inputs: ['Condition', 'Value'],
    outputs: ['Then', 'Else'],
  }),
  storyNode('flow.switch', 'Switch', 620, 0, {
    branching: true,
    inputs: ['Value', 'Data'],
    outputs: rainbow,
  }),
];

const edges: Edge[] = [
  {
    id: 'order-if',
    source: 'orders.load',
    sourceHandle: 'Out',
    target: 'flow.if',
    targetHandle: 'Condition',
  },
  {
    id: 'if-switch',
    source: 'flow.if',
    sourceHandle: 'Else',
    target: 'flow.switch',
    targetHandle: 'Value',
  },
];

// What a run leaves on the nodes: the If went to Else, and the Switch to green
const taken: Record<string, string> = { 'flow.if': 'Else', 'flow.switch': 'green' };

const nodesAfterRun: Node[] = nodes.map((node) => ({
  ...node,
  data: { ...node.data, executionStatus: 'success', takenBranch: taken[node.id] },
}));

interface BranchNodesCanvasProps {
  theme?: Theme;
  afterRun?: boolean;
}

const BranchNodesCanvas = ({ theme = lightTheme, afterRun = false }: BranchNodesCanvasProps) => (
  <div
    data-theme={theme.mode}
    style={
      {
        height: '100vh',
        background: 'var(--color-bg-primary)',
        ...themeToCSSVariables(theme),
        ...customThemeVariables(theme),
      } as React.CSSProperties
    }
  >
    <style>{globalStyles}</style>
    <style>{componentStyles}</style>
    <ReactFlowProvider>
      <ReactFlow
        defaultNodes={afterRun ? nodesAfterRun : nodes}
        defaultEdges={edges}
        nodeTypes={nodeTypes}
        fitView
      />
    </ReactFlowProvider>
  </div>
);

/**
 * A node that chooses a branch (one whose class implements `evaluateCondition`, as If and
 * Switch do) lists each port as a named row with its handle on it, and grows with its branches.
 */
const meta = {
  title: 'Components/Node/Control flow nodes',
  component: BranchNodesCanvas,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof BranchNodesCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An ordinary node beside an If and a Switch with seven cases
 */
export const BranchRows: Story = {};

export const DarkTheme: Story = {
  args: { theme: createTheme('dark') },
};

export const CustomTheme: Story = {
  args: {
    theme: createTheme('light', {
      background: { tertiary: '#fdecc8' },
      node: { background: '#fff8e7', border: '#c2410c' },
    }),
  },
};

/**
 * After a run, the row of the branch taken is marked and the others step back
 */
export const TakenBranch: Story = {
  args: { afterRun: true },
};

export const TakenBranchDarkTheme: Story = {
  args: { afterRun: true, theme: createTheme('dark') },
};

/**
 * `status.success` colors the row taken, and `text.disabled` the rows not taken
 */
export const TakenBranchCustomTheme: Story = {
  args: {
    afterRun: true,
    theme: createTheme('light', {
      status: { success: '#7c3aed' },
      text: { disabled: '#d6a77a' },
    }),
  },
};
