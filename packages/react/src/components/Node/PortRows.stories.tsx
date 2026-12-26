import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Edge, Node } from '@xyflow/react';
import type { PortDefinition } from '@crystalflow/types';
import { NodeCanvas } from '../../stories/NodeCanvas';
import { createTheme, lightTheme } from '../../types/theme';

const ports = (...list: PortDefinition[]): Record<string, PortDefinition> =>
  Object.fromEntries(list.map((port) => [port.id, port]));

const nodes: Node[] = [
  {
    id: 'request',
    type: 'custom',
    position: { x: 0, y: 40 },
    data: {
      label: 'HTTP Request',
      type: 'http.request',
      color: '#2196F3',
      inputs: ports(
        { id: 'url', label: 'URL', type: 'string', description: 'The address to call' },
        { id: 'headers', label: 'Headers', type: 'object', description: 'Sent with the request' },
        { id: 'body', label: 'Body', type: 'any' }
      ),
      outputs: ports(
        { id: 'data', label: 'Data', type: 'any', description: 'The body, parsed as JSON' },
        { id: 'status', label: 'Status', type: 'number', description: 'Such as 200 or 404' }
      ),
    },
  },
  {
    id: 'variable',
    type: 'custom',
    position: { x: 320, y: 0 },
    data: {
      label: 'Get Variable',
      type: 'variable.get',
      color: '#9C27B0',
      executionStatus: 'success',
      executionOutputs: { value: 42, exists: true },
      inputs: ports({ id: 'name', label: 'Name', type: 'string' }),
      outputs: ports(
        { id: 'value', label: 'Value', type: 'any', description: 'What the variable holds' },
        { id: 'exists', label: 'Exists', type: 'boolean', description: 'False if it was never set' }
      ),
    },
  },
  {
    id: 'if',
    type: 'custom',
    position: { x: 640, y: 40 },
    data: {
      label: 'If',
      type: 'flow.if',
      branching: true,
      inputs: ports({ id: 'condition', label: 'Condition', type: 'boolean' }),
      outputs: ports(
        { id: 'then', label: 'Then', type: 'any', description: 'Runs when the condition is true' },
        { id: 'else', label: 'Else', type: 'any', description: 'Runs when it is false' }
      ),
    },
  },
];

const edges: Edge[] = [
  {
    id: 'request-variable',
    source: 'request',
    sourceHandle: 'data',
    target: 'variable',
    targetHandle: 'name',
  },
  {
    id: 'variable-if',
    source: 'variable',
    sourceHandle: 'exists',
    target: 'if',
    targetHandle: 'condition',
  },
];

/**
 * Every node lists its ports as named rows, inputs on the left and outputs on the right, each
 * with its handle on it. Hover a row to read the port's description.
 */
const meta = {
  title: 'Components/Node/Port rows',
  component: NodeCanvas,
  parameters: { layout: 'fullscreen' },
  args: { nodes, edges, theme: lightTheme },
} satisfies Meta<typeof NodeCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Two ordinary nodes with several ports, the second after a run, beside an If
 */
export const SeveralPorts: Story = {};

export const DarkTheme: Story = {
  args: { theme: createTheme('dark') },
};

export const CustomTheme: Story = {
  args: {
    theme: createTheme('light', {
      node: { background: '#fff8e7', border: '#c2410c' },
      text: { secondary: '#7c2d12' },
    }),
  },
};
