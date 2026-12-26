import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReactFlowProvider, type Edge, type Node } from '@xyflow/react';
import type { NodeExecutionStatus, PortDefinition } from '@crystalflow/types';
import { WorkflowCanvas } from './WorkflowCanvas';
import type { ReactFlowExecutionState } from '../../hooks/useExecutionVisuals';
import { componentStyles, globalStyles } from '../../styles/cssInJs';
import {
  createTheme,
  customThemeVariables,
  lightTheme,
  themeToCSSVariables,
  type Theme,
} from '../../types/theme';

const ports = (...labels: string[]): Record<string, PortDefinition> =>
  Object.fromEntries(labels.map((label) => [label, { id: label, label, type: 'any' }]));

const storyNode = (id: string, x: number, y: number, data: Record<string, unknown> = {}): Node => ({
  id,
  type: 'custom',
  position: { x, y },
  data: { label: id, type: 'orders.step', inputs: ports('In'), outputs: ports('Out'), ...data },
});

const nodes: Node[] = [
  storyNode('Order', 40, 140, { color: '#2196F3', inputs: {} }),
  storyNode('Paid?', 320, 110, {
    type: 'flow.if',
    branching: true,
    inputs: ports('Condition'),
    outputs: ports('Then', 'Else'),
  }),
  storyNode('Ship', 640, 20, { color: '#2196F3' }),
  storyNode('Remind', 640, 240, { color: '#2196F3' }),
  storyNode('Thank', 920, 20, {
    renderNodeContent: () => <div style={{ padding: 16 }}>Thank (your own content)</div>,
  }),
];

const wire = (source: string, sourceHandle: string, target: string, targetHandle = 'In'): Edge => ({
  id: `${source}-${target}`,
  source,
  sourceHandle,
  target,
  targetHandle,
});

const edges: Edge[] = [
  wire('Order', 'Out', 'Paid?', 'Condition'),
  wire('Paid?', 'Then', 'Ship'),
  wire('Paid?', 'Else', 'Remind'),
  wire('Ship', 'Out', 'Thank'),
];

const statuses: Record<string, NodeExecutionStatus> = {
  Order: 'success',
  'Paid?': 'success',
  Ship: 'skipped',
  Remind: 'success',
  Thank: 'skipped',
};
const completed = { isActive: false, isCompleted: true };
const skipped = { isActive: false, isCompleted: false, isSkipped: true };

// What useExecutionVisuals makes of a run that went to Else
const noop = () => {};
const afterRun: ReactFlowExecutionState = {
  nodeVisualData: new Map(
    Object.entries(statuses).map(([id, executionStatus]) => [
      id,
      { executionStatus, takenBranch: id === 'Paid?' ? 'Else' : undefined },
    ])
  ),
  edgeStates: new Map([
    ['Order-Paid?', completed],
    ['Paid?-Ship', skipped],
    ['Paid?-Remind', completed],
    ['Ship-Thank', skipped],
  ]),
  executionProgress: { current: 3, total: 4 },
  isExecuting: false,
  reset: noop,
};

const SkippedBranchCanvas = ({ theme = lightTheme }: { theme?: Theme }) => (
  <div
    data-theme={theme.mode}
    style={
      {
        display: 'flex',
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
      <WorkflowCanvas
        nodes={nodes}
        edges={edges}
        onNodesChange={noop}
        onEdgesChange={noop}
        onConnect={noop}
        onNodeClick={noop}
        onPaneClick={noop}
        onDrop={noop}
        onDragOver={noop}
        executionState={afterRun}
        colorMode={theme.mode}
        reactFlowCustomization={{ showMiniMap: false }}
      />
    </ReactFlowProvider>
  </div>
);

/**
 * After a run, the nodes and wires of a branch that was not taken are dimmed, whether the library
 * or `renderNodeContent` draws the node.
 */
const meta = {
  title: 'Components/Canvas/Skipped branch',
  component: SkippedBranchCanvas,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SkippedBranchCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SkippedBranch: Story = {};

export const DarkTheme: Story = {
  args: { theme: createTheme('dark') },
};

/**
 * `text.disabled` colors the wires, borders and handles that were skipped
 */
export const CustomTheme: Story = {
  args: { theme: createTheme('light', { text: { disabled: '#c2410c' } }) },
};
