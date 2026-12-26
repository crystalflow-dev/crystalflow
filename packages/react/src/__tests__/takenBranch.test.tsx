/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { Executor, IfNode, SwitchNode, Workflow } from '@crystalflow/core';
import { WorkflowCanvas } from '../components/WorkflowCanvas/WorkflowCanvas';
import { useExecutionVisuals, type NodeVisualData } from '../hooks/useExecutionVisuals';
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
  ifNode.value = 'order';
  const switchNode = new SwitchNode('switch');
  switchNode.cases = ['paid', 'unpaid'];
  switchNode.value = 'unpaid';
  workflow.addNodeInstance(ifNode);
  workflow.addNodeInstance(switchNode);

  const flowNodes = (cases = switchNode.cases) => {
    const shown = new SwitchNode('shown');
    shown.cases = cases;
    const switchFlowNode = convertNodeToReactFlow(SwitchNode, 'switch', at);
    switchFlowNode.data.outputs = Object.fromEntries(
      shown.getOutputs().map((port) => [port.id, port])
    );
    return [convertNodeToReactFlow(IfNode, 'if', at), switchFlowNode];
  };
  const nodes = flowNodes();

  const executor = new Executor();
  const renders: Map<string, NodeVisualData>[] = [];
  const { result, rerender } = renderHook(
    (props) => {
      const visuals = useExecutionVisuals(executor, props.nodes, workflow.connections, {
        nodeTransitionDelay,
      });
      renders.push(visuals.nodeVisualData);
      return visuals;
    },
    { initialProps: { nodes } }
  );
  const setCases = (cases: string[]) => {
    switchNode.cases = cases;
    rerender({ nodes: flowNodes() });
  };
  const run = () =>
    act(async () => {
      await executor.execute(workflow);
    });
  const taken = (id: string) => result.current.nodeVisualData.get(id)?.takenBranch;

  return {
    nodes,
    executor,
    workflow,
    ifNode,
    switchNode,
    result,
    run,
    taken,
    setCases,
    flowNodes,
    rerender,
    renders,
  };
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

  it('does not move to another case when the cases are renumbered', async () => {
    const { run, taken, setCases } = setup();
    await run();

    setCases(['paid', 'unpaid', 'refunded']);
    expect(taken('switch')).toBe('case_1');

    setCases(['unpaid', 'refunded']);
    expect(taken('switch')).toBeUndefined();
  });

  it('is not given to another case when the cases are edited during the run', async () => {
    const { executor, workflow, taken, setCases, flowNodes, rerender } = setup();
    executor.on('onStateChange', () => rerender({ nodes: flowNodes(['unpaid', 'refunded']) }));
    // Not in act, which would hold the edit back until the run is over
    await executor.execute(workflow);
    await waitFor(() => expect(taken('if')).toBe('elseOutput'));
    expect(taken('switch')).toBeUndefined();

    setCases(['paid', 'unpaid']);
    expect(taken('switch')).toBe('case_1');
  });

  it('follows an edit that does reach the engine during the run', async () => {
    const { executor, workflow, switchNode, taken, flowNodes, rerender } = setup();
    executor.on('onStateChange', () => {
      switchNode.cases = ['unpaid', 'refunded'];
      rerender({ nodes: flowNodes() });
    });
    await executor.execute(workflow);
    await waitFor(() => expect(taken('switch')).toBe('case_0'));
  });

  it('is marked under a label that the app gave the port on the canvas', async () => {
    const { nodes, run, taken } = setup();
    const outputs = nodes[0].data.outputs as Record<string, { label: string }>;
    outputs.elseOutput = { ...outputs.elseOutput, label: 'Sinon' };
    await run();
    expect(taken('if')).toBe('elseOutput');
  });

  it('is marked when the hook only hears of the branch', async () => {
    const { executor, taken, run } = setup();
    // As for a run already past the start of the node when the hook subscribes
    const emit = executor.emitAsync.bind(executor);
    executor.emitAsync = (async (event: string, ...args: unknown[]) => {
      if (event === 'beforeExecute' || event === 'onNodeStart') return;
      await emit(event, ...args);
    }) as typeof executor.emitAsync;
    await run();
    expect(taken('switch')).toBe('case_1');
  });

  it('stays cleared when the reset comes during the paced replay', async () => {
    const { result, run } = setup(50);
    await run();
    act(() => result.current.reset());

    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(result.current.nodeVisualData.get('if')?.executionStatus).toBe('idle');
  });

  it('is never drawn on the replay of an earlier run', async () => {
    const { ifNode, run, taken, renders } = setup(50);
    await run();
    ifNode.condition = true;
    await run();
    await waitFor(() => expect(taken('if')).toBe('thenOutput'));

    const marked = renders.map((data) => data.get('if')).filter((data) => data?.takenBranch);
    marked.forEach((data) => expect(Object.keys(data!.outputs!)).toEqual([data!.takenBranch]));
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
