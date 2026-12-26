import type { Meta, StoryObj } from '@storybook/react-vite';
import { PropertyPanel } from './PropertyPanel';
import { componentStyles, globalStyles } from '../../styles/cssInJs';
import {
  createTheme,
  customThemeVariables,
  lightTheme,
  themeToCSSVariables,
  type Theme,
} from '../../types/theme';

/**
 * PropertyPanel displays and allows editing of properties for the selected node.
 * It dynamically generates form controls based on the node's metadata.
 */
const meta = {
  title: 'Components/PropertyPanel',
  component: PropertyPanel,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: 'A property inspector panel for viewing and editing selected node properties.',
      },
    },
  },
  tags: ['autodocs'],
  argTypes: {
    node: {
      description: 'The currently selected node',
    },
    onUpdate: {
      description: 'Callback when a property value changes',
      action: 'updated',
    },
    onClose: {
      description: 'Callback when panel is closed',
      action: 'closed',
    },
  },
} satisfies Meta<typeof PropertyPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Panel with no node selected
 */
export const NoSelection: Story = {
  args: {
    node: undefined,
  },
};

/**
 * Panel showing properties of a selected node
 */
export const WithSelectedNode: Story = {
  args: {
    node: {
      id: 'node-1',
      type: 'custom',
      position: { x: 0, y: 0 },
      data: {
        label: 'Add Numbers',
        type: 'math.add',
        category: 'Math',
        inputs: {
          a: { id: 'a', type: 'number', label: 'A', defaultValue: 5 },
          b: { id: 'b', type: 'number', label: 'B', defaultValue: 10 },
        },
        outputs: {
          result: { id: 'result', type: 'number', label: 'Result' },
        },
      },
    },
  },
};

// The panel draws its colors from the stylesheets WorkflowBuilder injects
const themed = (theme: Theme): Pick<Story, 'decorators'> => ({
  decorators: [
    (Panel) => (
      <div
        data-theme={theme.mode}
        style={
          {
            width: 350,
            ...themeToCSSVariables(theme),
            ...customThemeVariables(theme),
          } as React.CSSProperties
        }
      >
        <style>{globalStyles}</style>
        <style>{componentStyles}</style>
        <Panel />
      </div>
    ),
  ],
});

/**
 * The ports of the selected node, one group for each side that has any. A Switch lists one
 * output per case; a description shows under the port that has one.
 */
export const Ports: Story = {
  ...themed(lightTheme),
  args: {
    node: {
      id: 'node-1',
      type: 'custom',
      position: { x: 0, y: 0 },
      data: {
        label: 'Route order',
        type: 'orders.route',
        category: 'Flow Control',
        inputs: {
          value: {
            id: 'value',
            type: 'string',
            label: 'Status',
            description: 'Compared with each case, in order',
          },
          data: { id: 'data', type: 'any', label: 'Data' },
        },
        outputs: {
          case_0: { id: 'case_0', type: 'any', label: 'paid' },
          case_1: { id: 'case_1', type: 'any', label: 'awaiting-manual-review-by-accounting' },
          default: {
            id: 'default',
            type: 'any',
            label: 'Default',
            description: 'Runs when no case matches the status',
          },
        },
        properties: {
          cases: { id: 'cases', type: 'array', label: 'Cases' },
        },
        cases: ['paid', 'awaiting-manual-review-by-accounting'],
      },
    },
  },
};

export const PortsDarkTheme: Story = {
  ...themed(createTheme('dark')),
  args: Ports.args,
};

export const PortsCustomTheme: Story = {
  ...themed(
    createTheme('light', {
      background: { primary: '#fff8e7', secondary: '#fdf0d5', tertiary: '#fdecc8' },
      text: { primary: '#431407', secondary: '#9a3412' },
      border: { secondary: '#fdba74' },
      button: { primary: '#c2410c' },
    })
  ),
  args: Ports.args,
};
