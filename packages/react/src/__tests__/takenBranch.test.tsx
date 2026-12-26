/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { Executor, IfNode, SwitchNode, Workflow } from '@crystalflow/core';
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

const at = { x: 0, y: 0 };
const noop = () => {};

const setup = (nodeTransitionDelay = 0) => {
  const workflow = new Workflow();
  const ifNode = new IfNode('if');
  ifNode.condition = false;
  const switchNode = new SwitchNode('switch');
  switchNode.cases = ['paid', 'unpaid'];
  switchNode.value = 'unpaid';
  workflow.addNodeInstance(ifNode);
  workflow.addNodeInstance(switchNode);

  const switchFlowNode = convertNodeToReactFlow(SwitchNode, 'switch', at);
  switchFlowNode.data.outputs = Object.fromEntries(
    switchNode.getOutputs().map((port) => [port.id, port])
  );
  const nodes = [convertNodeToReactFlow(IfNode, 'if', at), switchFlowNode];

  const executor = new Executor();
  const { result } = renderHook(() =>
    useExecutionVisuals(executor, nodes, workflow.connections, { nodeTransitionDelay })
  );
  const run = () =>
    act(async () => {
      await executor.execute(workflow);
    });
  const taken = (id: string) => result.current.nodeVisualData.get(id)?.takenBranch;

  return { nodes, ifNode, result, run, taken };
};

describe('the branch taken, after a run of the engine', () => {
  it('is known for an If and for a Switch, and forgotten on reset', async () => {
    const { result, run, taken } = setup();
    expect(taken('if')).toBeUndefined();

    await run();
    expect(taken('if')).toBe('elseOutput');
    expect(taken('switch')).toBe('case_1');

    act(() => result.current.reset());
    expect(taken('if')).toBeUndefined();
    expect(taken('switch')).toBeUndefined();
  });

  it('follows the next run', async () => {
    const { ifNode, run, taken } = setup();
    await run();
    ifNode.condition = true;
    await run();
    expect(taken('if')).toBe('thenOutput');
  });

  it('is not told while the paced node state is still behind', async () => {
    const { result, run, taken } = setup(150);
    await run();
    expect(result.current.nodeVisualData.get('if')?.executionStatus).not.toBe('success');
    expect(taken('if')).toBeUndefined();

    await waitFor(() => expect(taken('if')).toBe('elseOutput'));
    expect(result.current.nodeVisualData.get('if')?.executionStatus).toBe('success');
  });

  it('reaches the rows on the canvas', async () => {
    const { nodes, result, run } = setup();
    await run();

    const canvas = () => (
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
          executionState={result.current}
        />
      </ReactFlowProvider>
    );
    const { container, rerender } = render(canvas());
    const taken = () =>
      Array.from(container.querySelectorAll('.node-row--taken')).map((row) => row.textContent);
    expect(taken()).toEqual(['Else', 'unpaid']);

    act(() => result.current.reset());
    rerender(canvas());
    expect(taken()).toEqual([]);
    expect(container.querySelectorAll('.node-row--not-taken')).toHaveLength(0);
  });
});
