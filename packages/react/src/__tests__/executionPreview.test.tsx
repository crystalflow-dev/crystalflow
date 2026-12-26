/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { useState } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { ReactFlow, ReactFlowProvider, type Node as ReactFlowNode } from '@xyflow/react';
import {
  Executor,
  IfNode,
  Node,
  SwitchNode,
  Workflow,
  defineNode,
  Input,
  Output,
} from '@crystalflow/core';
import type { PortDefinition } from '@crystalflow/types';
import { CustomNode } from '../components/Node/CustomNode';
import { WorkflowCanvas } from '../components/WorkflowCanvas/WorkflowCanvas';
import { useExecutionVisuals } from '../hooks/useExecutionVisuals';
import { convertNodeToReactFlow } from '../utils/nodeConverter';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

@defineNode({ type: 'test.sum', label: 'Sum', category: 'Test', autoRegister: false })
class SumNode extends Node {
  @Output({ type: 'number', label: 'Total' })
  sum?: number;

  execute() {}
}

const at = { x: 0, y: 0 };
const nodeTypes = { custom: CustomNode };

const withData = (node: ReactFlowNode, data: Record<string, unknown>): ReactFlowNode => ({
  ...node,
  data: { ...node.data, ...data },
});

const portsOf = (labels: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(labels).map(([id, label]) => [id, { id, label, type: 'any' } as PortDefinition])
  );

const canvas = (node: ReactFlowNode) => (
  <div style={{ width: 800, height: 600 }}>
    <ReactFlowProvider>
      <ReactFlow nodes={[node]} nodeTypes={nodeTypes} />
    </ReactFlowProvider>
  </div>
);

const previewOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.node-execution-preview > div'))
    .slice(1) // the title
    .map((row) => row.textContent);

const switchFlowNode = (cases: string[], rename = (label: string) => label) => {
  const shown = new SwitchNode('shown');
  shown.cases = cases;
  return withData(convertNodeToReactFlow(SwitchNode, 'n1', at), {
    outputs: Object.fromEntries(
      shown.getOutputs().map((port) => [port.id, { ...port, label: rename(port.label) }])
    ),
  });
};

const sumNode = convertNodeToReactFlow(SumNode, 'n1', at);

describe('the output preview of a node', () => {
  afterEach(() => jest.restoreAllMocks());

  it('names a value of an ordinary node by the label of its port', () => {
    const { container } = render(canvas(withData(sumNode, { executionOutputs: { sum: 3 } })));

    expect(previewOf(container)).toEqual(['Total:3']);
  });

  it('names a value of an If by its branch', () => {
    const node = convertNodeToReactFlow(IfNode, 'n1', at);
    const { container } = render(
      canvas(withData(node, { executionOutputs: { thenOutput: 'order' } }))
    );

    expect(previewOf(container)).toEqual(['Then:order']);
  });

  it('names a value of a Switch by its case', () => {
    const node = switchFlowNode(['paid', 'unpaid']);
    const { container } = render(canvas(withData(node, { executionOutputs: { case_1: 'order' } })));

    expect(previewOf(container)).toEqual(['unpaid:order']);
  });

  it('falls back to the key when the port has no label or is gone', () => {
    const outputs = portsOf({ bare: undefined, empty: '' });
    const executionOutputs = { bare: 1, empty: 2, gone: 3 };
    const { container, rerender } = render(
      canvas(withData(sumNode, { outputs, executionOutputs }))
    );
    expect(previewOf(container)).toEqual(['bare:1', 'empty:2', 'gone:3']);

    rerender(canvas(withData(sumNode, { outputs: undefined, executionOutputs })));
    expect(previewOf(container)).toEqual(['bare:1', 'empty:2', 'gone:3']);
  });

  it('prefers a label of the run to the current one', () => {
    const { container } = render(
      canvas(
        withData(sumNode, {
          outputs: portsOf({ a: 'New', b: 'New' }),
          executionOutputs: { a: 1, b: 2 },
          executionOutputLabels: { a: 'Old' },
        })
      )
    );

    expect(previewOf(container)).toEqual(['Old:1', 'New:2']);
  });

  it('gives the full label in a title, since a long one is cut', () => {
    const url = 'https://example.com/orders/2026/12/very-long-case';
    const node = switchFlowNode([url]);
    const { container } = render(canvas(withData(node, { executionOutputs: { case_0: 1 } })));

    expect(container.querySelector(`.node-execution-preview [title="${url}"]`)).not.toBeNull();
  });

  it('keeps both values when two ports share a label', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(
      canvas(
        withData(sumNode, {
          outputs: portsOf({ a: 'Result', b: 'Result' }),
          executionOutputs: { a: 1, b: 2 },
        })
      )
    );

    expect(previewOf(container)).toEqual(['Result:1', 'Result:2']);
    // React warns here if two rows have the same key
    const messages = error.mock.calls.map(([message]) => String(message));
    expect(messages.filter((message) => message.includes('same key'))).toEqual([]);
  });

  it('follows a label that changes after the run', () => {
    const executionOutputs = { sum: 3 };
    const { container, rerender } = render(canvas(withData(sumNode, { executionOutputs })));

    rerender(
      canvas(withData(sumNode, { executionOutputs, outputs: portsOf({ sum: 'Grand total' }) }))
    );
    expect(previewOf(container)).toEqual(['Grand total:3']);
  });

  it('does not render the content again for outputs rebuilt with the same labels', () => {
    const renderNodeContent = jest.fn(() => 'mine');
    const executionOutputs = { sum: 3 };
    const node = withData(sumNode, {
      renderNodeContent,
      executionOutputs,
      outputs: portsOf({ sum: 'Total' }),
    });
    const { rerender } = render(canvas(node));
    const calls = renderNodeContent.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    rerender(canvas(withData(node, { outputs: portsOf({ sum: 'Total' }) })));
    expect(renderNodeContent).toHaveBeenCalledTimes(calls);
  });
});

/** Chooses a case, then takes until `finish` to complete */
@defineNode({ type: 'test.slowSwitch', label: 'Slow', category: 'Test', autoRegister: false })
class SlowSwitchNode extends SwitchNode {
  finish = () => {};
  private done = new Promise<void>((resolve) => (this.finish = resolve));

  async execute() {
    super.execute();
    await this.done;
  }
}

@defineNode({ type: 'test.keys', label: 'Keys', category: 'Test', autoRegister: false })
class KeysNode extends Node {
  @Output({ type: 'any', label: 'Keys' })
  keys: string[] = [];

  execute() {}
}

/** Has one output for each key it receives */
@defineNode({ type: 'test.split', label: 'Split', category: 'Test', autoRegister: false })
class SplitNode extends Node {
  @Input({ type: 'any', label: 'Keys' })
  keys: string[] = [];

  getOutputs() {
    return this.keys.map((label, i) => ({ id: `key_${i}`, label, type: 'any' }));
  }

  execute() {
    this.keys.forEach((key, i) => this.setOutput(`key_${i}`, key.toUpperCase()));
  }
}

describe('the output preview after a run of the engine', () => {
  const noop = () => {};

  const setup = (node: Node, flowNode: ReactFlowNode, nodeTransitionDelay = 0) => {
    const workflow = new Workflow();
    workflow.addNodeInstance(node);
    const executor = new Executor();
    // Every name and value given to the canvas, in order
    const drawn: string[] = [];
    let show: (flowNode: ReactFlowNode) => void = noop;

    const Canvas = () => {
      const [nodes, setNodes] = useState([flowNode]);
      show = (next) => setNodes([next]);
      const visuals = useExecutionVisuals(executor, nodes, workflow.connections, {
        nodeTransitionDelay,
      });
      const { outputs = {}, outputLabels } = visuals.nodeVisualData.get('n1')!;
      Object.keys(outputs).forEach((key) => drawn.push(`${outputLabels?.[key]}:${outputs[key]}`));
      return (
        <ReactFlowProvider>
          <WorkflowCanvas
            nodes={nodes}
            edges={[]}
            onNodesChange={noop}
            onEdgesChange={noop}
            onConnect={noop}
            onNodeClick={noop}
            onPaneClick={noop}
            onDrop={noop}
            onDragOver={noop}
            executionState={visuals}
          />
        </ReactFlowProvider>
      );
    };

    const { container } = render(<Canvas />);
    return {
      workflow,
      executor,
      container,
      drawn,
      // Plain state updates, as an app makes: they reach the canvas later than the engine
      show: (next: ReactFlowNode) => show(next),
      execute: () => executor.execute(workflow),
      run: () => act(async () => void (await executor.execute(workflow))),
    };
  };

  const setupSwitch = ({
    node = new SwitchNode('n1'),
    rename = (label: string) => label,
    delay = 0,
  } = {}) => {
    node.cases = ['paid', 'unpaid'];
    node.value = 'unpaid';
    node.data = 'order';
    const rest = setup(node, switchFlowNode(node.cases as string[], rename), delay);
    const edit = (cases: string[]) => {
      node.cases = cases;
      rest.show(switchFlowNode(cases, rename));
    };
    return { ...rest, node, edit };
  };

  it('keeps the case that ran when the cases are renumbered', async () => {
    const { container, edit, run } = setupSwitch();
    await run();
    act(() => edit(['unpaid', 'refunded']));

    expect(previewOf(container)).toEqual(['unpaid:order']);
  });

  // These do not run in act, which would hold the edits back until the run is over
  it('names the case that ran when renamed cases are edited before the node runs', async () => {
    const { executor, container, edit, execute } = setupSwitch({
      rename: (label) => `The ${label}`,
    });
    executor.on('onPlanBuilt', () => edit(['unpaid', 'refunded']));
    await execute();

    await waitFor(() => expect(previewOf(container)).toEqual(['unpaid:order']));
  });

  it('names the case that ran when the canvas is behind the engine', async () => {
    const { executor, container, edit, execute } = setupSwitch();
    executor.on('onStateChange', (state) => {
      if (state.nodeStates.get('n1') === 'running') edit(['unpaid', 'refunded']);
    });
    await execute();

    await waitFor(() => expect(previewOf(container)).toEqual(['unpaid:order']));
  });

  it('names the case that ran when the cases are edited while the node is busy', async () => {
    const node = new SlowSwitchNode('n1');
    const { container, edit, execute } = setupSwitch({ node });
    const running = execute();
    await waitFor(() => expect(node.getOutput('case_1')).toBe('order'));
    edit(['unpaid', 'refunded']);
    await waitFor(() => expect(container.textContent).toContain('refunded'));
    node.finish();
    await running;

    await waitFor(() => expect(previewOf(container)).toEqual(['unpaid:order']));
  });

  it('never gives the outputs of one run the labels of another', async () => {
    const { node, container, edit, run, drawn } = setupSwitch({ delay: 50 });
    await run();
    await waitFor(() => expect(previewOf(container)).toEqual(['unpaid:order']));

    node.value = 'refunded';
    node.data = 'invoice';
    act(() => edit(['void', 'refunded']));
    await run();
    await waitFor(() => expect(previewOf(container)).toEqual(['refunded:invoice']));

    expect([...new Set(drawn)]).toEqual(['unpaid:order', 'refunded:invoice']);
  });

  it('keeps the newer of two overlapping runs, under its labels, when the older one ends last', async () => {
    const { workflow, executor, container, execute } = setupSwitch();
    const slow = new SlowSwitchNode('n2');
    slow.value = 'any';
    slow.data = true;
    workflow.addNodeInstance(slow);
    const running = execute();
    await waitFor(() => expect(slow.getOutput('default')).toBe(true));

    const other = new SwitchNode('n1');
    other.cases = ['void', 'refunded'];
    other.value = 'refunded';
    other.data = 'invoice';
    const overlapping = new Workflow();
    overlapping.addNodeInstance(other);
    await executor.execute(overlapping);
    await waitFor(() => expect(previewOf(container)).toEqual(['refunded:invoice']));

    await act(async () => {
      slow.finish();
      await running;
    });
    expect(previewOf(container)).toEqual(['refunded:invoice']);
  });

  it('names the outputs that depend on an input by what the node received', async () => {
    const flowNode = convertNodeToReactFlow(SplitNode, 'n1', at);
    const { workflow, container, run } = setup(new SplitNode('n1'), flowNode);
    const source = new KeysNode('source');
    workflow.addNodeInstance(source);
    workflow.connect('source', 'keys', 'n1', 'keys');

    source.keys = ['a', 'b'];
    await run();
    expect(previewOf(container)).toEqual(['a:A', 'b:B']);

    source.keys = ['x', 'y'];
    await run();
    expect(previewOf(container)).toEqual(['x:X', 'y:Y']);
  });

  it('keeps a case with no label from taking the label of another', async () => {
    const { node, container, edit, run } = setupSwitch();
    node.value = '';
    act(() => edit(['', 'paid']));
    await run();
    act(() => edit(['paid']));

    expect(previewOf(container)).toEqual(['case_0:order']);
  });

  it('follows the name the app gives a branch of an If', async () => {
    const node = new IfNode('n1');
    node.condition = true;
    node.value = 'order';
    const flowNode = convertNodeToReactFlow(IfNode, 'n1', at);
    const { container, show, run } = setup(node, flowNode);
    await run();
    expect(previewOf(container)).toEqual(['Then:order']);

    act(() => show(withData(flowNode, { outputs: portsOf({ thenOutput: 'Alors' }) })));
    expect(previewOf(container)).toEqual(['Alors:order']);
  });
});
