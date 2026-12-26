/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import type { Node as ReactFlowNode } from '@xyflow/react';
import { IfNode, SwitchNode, Workflow } from '@crystalflow/core';
import { WorkflowBuilder } from '../components/WorkflowBuilder';
import { useReactFlowState } from '../hooks';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const canvasNode = (id: string): ReactFlowNode => ({ id, position: { x: 0, y: 0 }, data: {} });

describe('generateNodeId', () => {
  it('skips the ids of a loaded workflow, even through a callback taken before the load', () => {
    const { result } = renderHook(() => useReactFlowState(null));
    const { generateNodeId, loadWorkflow } = result.current;

    act(() => {
      loadWorkflow([canvasNode('node-1'), canvasNode('node-3')]);
      expect([generateNodeId(), generateNodeId()]).toEqual(['node-2', 'node-4']);
    });
    expect(result.current.generateNodeId()).toBe('node-5');
  });

  it('skips the ids of nodes added by the host or by React Flow', () => {
    const { result } = renderHook(() => useReactFlowState(null));

    act(() => {
      result.current.addNode(canvasNode('node-1'));
      result.current.onNodesChange([{ type: 'add', item: canvasNode('node-2') }]);
    });
    expect(result.current.generateNodeId()).toBe('node-3');
  });
});

describe('WorkflowBuilder with an initial workflow', () => {
  it('gives dropped nodes ids of their own, so the panel shows the one clicked', () => {
    const workflow = new Workflow('w', 'W');
    workflow.addNode('flow.if', { id: 'node-1', position: { x: 0, y: 0 } });
    const { container } = render(
      <WorkflowBuilder nodes={[IfNode, SwitchNode]} initialWorkflow={workflow.toJSON()} />
    );
    const canvasNodes = () =>
      Array.from(container.querySelectorAll<HTMLElement>('.react-flow__node'));
    expect(canvasNodes().map((node) => node.dataset.id)).toEqual(['node-1']);

    const dropSwitch = () => {
      const item = Array.from(container.querySelectorAll('[draggable="true"]')).find((el) =>
        el.textContent?.includes('flow.switch')
      ) as Element;
      const dataTransfer = { setData() {}, effectAllowed: '', dropEffect: '' };
      fireEvent.dragStart(item, { dataTransfer });
      fireEvent.drop(container.querySelector('.react-flow') as Element, { dataTransfer });
    };
    dropSwitch();
    dropSwitch();
    expect(canvasNodes().map((node) => node.dataset.id)).toEqual(['node-1', 'node-2', 'node-3']);

    fireEvent.click(canvasNodes()[1]);
    expect(container.querySelector('.property-panel__node-info-code')?.textContent).toBe(
      'flow.switch'
    );
  });
});
