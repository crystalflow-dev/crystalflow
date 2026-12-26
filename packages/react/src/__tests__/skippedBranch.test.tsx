/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { ReactFlowProvider, type Edge, type Node } from '@xyflow/react';
import { Executor, IfNode, Workflow } from '@crystalflow/core';
import { WorkflowCanvas } from '../components/WorkflowCanvas/WorkflowCanvas';
import { useExecutionVisuals, type UseExecutionVisualsOptions } from '../hooks/useExecutionVisuals';
import { convertNodeToReactFlow } from '../utils/nodeConverter';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const noop = () => {};

// Three Ifs stand in for a workflow: `if` leads to `a` by Then and to `b` by Else
const setup = (options: UseExecutionVisualsOptions = {}) => {
  const workflow = new Workflow();
  const [ifNode] = ['if', 'a', 'b'].map((id) => {
    const node = new IfNode(id);
    node.condition = false;
    workflow.addNodeInstance(node);
    return node;
  });
  const toA = workflow.connect('if', 'thenOutput', 'a', 'value').id;
  const toB = workflow.connect('if', 'elseOutput', 'b', 'value').id;

  // Sizes and handles written out, because jsdom measures nothing and wires need both
  const nodes = ['if', 'a', 'b'].map((id): Node => {
    const handle = { x: 0, y: 0, width: 1, height: 1 };
    return {
      ...convertNodeToReactFlow(IfNode, id, { x: 0, y: 0 }),
      className: 'mine',
      width: 200,
      height: 100,
      handles: [
        { ...handle, id: 'value', type: 'target', position: 'left' as never },
        { ...handle, id: 'thenOutput', type: 'source', position: 'right' as never },
        { ...handle, id: 'elseOutput', type: 'source', position: 'right' as never },
      ],
    };
  });
  const edges = [...workflow.connections.values()].map(
    (connection): Edge => ({
      id: connection.id,
      source: connection.sourceNodeId,
      sourceHandle: connection.sourcePort,
      target: connection.targetNodeId,
      targetHandle: connection.targetPort,
      className: 'mine',
    })
  );

  const executor = new Executor();
  const renders: { node?: string; wire?: boolean }[] = [];
  const { result } = renderHook(() => {
    const visuals = useExecutionVisuals(executor, nodes, workflow.connections, options);
    renders.push({
      node: visuals.nodeVisualData.get('a')?.executionStatus,
      wire: visuals.edgeStates.get(toA)?.isSkipped,
    });
    return visuals;
  });
  const run = () =>
    act(async () => {
      await executor.execute(workflow);
    });
  const cutElse = () => workflow.removeConnection(toB);
  const seen = () => ({
    a: result.current.nodeVisualData.get('a')?.executionStatus,
    toA: Boolean(result.current.edgeStates.get(toA)?.isSkipped),
    b: result.current.nodeVisualData.get('b')?.executionStatus,
    toB: Boolean(result.current.edgeStates.get(toB)?.isSkipped),
  });
  const canvas = (canvasNodes = nodes) => (
    <ReactFlowProvider>
      <WorkflowCanvas
        nodes={canvasNodes}
        edges={edges}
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

  return { executor, workflow, ifNode, nodes, result, run, seen, renders, canvas, toA, cutElse };
};

const idle = { a: 'idle', toA: false, b: 'idle', toB: false };

describe('the branch a run skipped', () => {
  it('is not replaced by an earlier run that ends after a newer one', async () => {
    const { executor, workflow, ifNode, run, seen } = setup();
    let again = true;
    executor.on('afterExecute', async () => {
      if (!again) return;
      again = false;
      ifNode.condition = true;
      await executor.execute(workflow);
    });
    await run();
    expect(seen()).toEqual({ a: 'success', toA: false, b: 'skipped', toB: true });
  });

  it('is known for its nodes and wires, and forgotten on reset', async () => {
    const { result, run, seen } = setup();
    expect(seen()).toEqual(idle);

    await run();
    expect(seen()).toEqual({ a: 'skipped', toA: true, b: 'success', toB: false });

    act(() => result.current.reset());
    expect(seen()).toEqual(idle);
  });

  it('follows the next run', async () => {
    const { ifNode, run, seen } = setup();
    await run();
    ifNode.condition = true;
    await run();
    expect(seen()).toEqual({ a: 'success', toA: false, b: 'skipped', toB: true });
  });

  it('shows on a wire and its node in the same render when states are paced', async () => {
    const { run, seen, renders } = setup({ nodeTransitionDelay: 50 });
    await run();
    expect(seen()).toEqual(idle);

    await waitFor(() => expect(seen().a).toBe('skipped'));
    renders.forEach(({ node, wire }) => expect(Boolean(wire)).toBe(node === 'skipped'));
  });

  it('stays cleared when the reset comes during the paced replay', async () => {
    const { result, run, seen } = setup({ nodeTransitionDelay: 50 });
    await run();
    act(() => result.current.reset());

    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(seen()).toEqual(idle);
  });

  it('is forgotten by the auto reset even when no wire of the run completed', async () => {
    const { run, seen, cutElse } = setup({ autoReset: true, autoResetDelay: 50 });
    cutElse();
    await run();
    expect(seen()).toMatchObject({ a: 'skipped', toA: true });

    await waitFor(() => expect(seen()).toEqual(idle));
  });

  it('is marked on the canvas beside the classes already there, and unmarked on reset', async () => {
    const { result, run, canvas, toA } = setup();
    await run();
    const { container, rerender } = render(canvas());
    const marked = (selector: string) =>
      Array.from(container.querySelectorAll(selector)).map((el) => el.getAttribute('data-id'));

    expect(marked('.react-flow__node.mine.execution-skipped')).toEqual(['a']);
    expect(marked('.react-flow__edge.mine.edge-skipped')).toEqual([toA]);

    act(() => result.current.reset());
    rerender(canvas());
    expect(marked('.react-flow__edge')).toHaveLength(2);
    expect(marked('.execution-skipped, .edge-skipped')).toEqual([]);
  });

  it('is marked on a node drawn by renderNodeContent', async () => {
    const { nodes, run, canvas } = setup();
    await run();
    const custom = nodes.map((node) => ({
      ...node,
      data: { ...node.data, branching: false, renderNodeContent: () => 'mine' },
    }));
    const { container } = render(canvas(custom));
    expect(container.querySelector('[data-id="a"]')?.className).toContain('execution-skipped');
  });
});
