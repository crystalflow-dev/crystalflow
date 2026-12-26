/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { render } from '@testing-library/react';
import { ReactFlow, ReactFlowProvider, type Node as ReactFlowNode } from '@xyflow/react';
import { IfNode, Node, SwitchNode, defineNode, Input, Output } from '@crystalflow/core';
import { CustomNode } from '../components/Node/CustomNode';
import { convertNodeToReactFlow } from '../utils/nodeConverter';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

@defineNode({ type: 'test.plain', label: 'Plain', category: 'Test', autoRegister: false })
class PlainNode extends Node {
  @Input({ type: 'any', label: 'In' })
  in?: unknown;

  @Output({ type: 'any', label: 'Out' })
  out?: unknown;

  execute() {}
}

@defineNode({
  type: 'test.arrowBranch',
  label: 'Arrow branch',
  category: 'Test',
  autoRegister: false,
})
class ArrowBranchNode extends Node {
  @Output({ type: 'any', label: 'Yes' })
  yes?: unknown;

  execute() {}

  evaluateCondition = () => 'yes';
}

const at = { x: 0, y: 0 };

const renderNode = (node: ReactFlowNode) =>
  render(
    <div style={{ width: 800, height: 600 }}>
      <ReactFlowProvider>
        <ReactFlow nodes={[node]} nodeTypes={{ custom: CustomNode }} />
      </ReactFlowProvider>
    </div>
  ).container;

const rowsOf = (container: HTMLElement, side: 'input' | 'output') =>
  Array.from(container.querySelectorAll<HTMLElement>(`.node-row--${side}`)).map((row) => ({
    label: row.textContent,
    handle: row.querySelector('.react-flow__handle')?.getAttribute('data-handleid'),
  }));

describe('convertNodeToReactFlow and control flow nodes', () => {
  it('marks a node that chooses a branch', () => {
    expect(convertNodeToReactFlow(IfNode, 'n1', at).data.branching).toBe(true);
    expect(convertNodeToReactFlow(SwitchNode, 'n2', at).data.branching).toBe(true);
  });

  it('marks a node whose evaluateCondition is a class field, as the engine does', () => {
    expect(convertNodeToReactFlow(ArrowBranchNode, 'n1', at).data.branching).toBe(true);
  });

  it('does not mark a node that has no branch to choose', () => {
    expect(convertNodeToReactFlow(PlainNode, 'n1', at).data.branching).toBe(false);
  });
});

describe('CustomNode on a control flow node', () => {
  it('lists each output of an If as a named row that carries its handle', () => {
    const container = renderNode(convertNodeToReactFlow(IfNode, 'n1', at));

    expect(rowsOf(container, 'output')).toEqual([
      { label: 'Then', handle: 'thenOutput' },
      { label: 'Else', handle: 'elseOutput' },
    ]);
  });

  it('lists each input of an If as a named row that carries its handle', () => {
    const container = renderNode(convertNodeToReactFlow(IfNode, 'n1', at));

    expect(rowsOf(container, 'input')).toEqual([
      { label: 'Condition', handle: 'condition' },
      { label: 'Value', handle: 'value' },
    ]);
  });

  it('gives a Switch one row per case and one for the default', () => {
    const node = convertNodeToReactFlow(SwitchNode, 'n1', at);
    const cases = ['paid', 'unpaid'];
    const instance = new SwitchNode('probe');
    instance.cases = cases;
    node.data = {
      ...node.data,
      cases,
      outputs: Object.fromEntries(instance.getOutputs().map((port) => [port.id, port])),
    };

    expect(rowsOf(renderNode(node), 'output')).toEqual([
      { label: 'paid', handle: 'case_0' },
      { label: 'unpaid', handle: 'case_1' },
      { label: 'Default', handle: 'default' },
    ]);
  });

  it('shows the fork mark and the type in its header', () => {
    const container = renderNode(convertNodeToReactFlow(IfNode, 'n1', at));

    expect(container.querySelector('.node-content--branch .node-branch-mark')).not.toBeNull();
    expect(container.querySelector('.node-header-type')?.textContent).toBe('flow.if');
  });

  it('keeps the rows under the content of renderNodeContent, in place of the header', () => {
    const node = convertNodeToReactFlow(IfNode, 'n1', at);
    node.data = { ...node.data, renderNodeContent: () => <div className="mine">mine</div> };
    const container = renderNode(node);

    expect(container.querySelector('.node-branch-custom-content .mine')).not.toBeNull();
    expect(container.querySelector('.node-header')).toBeNull();
    expect(rowsOf(container, 'output')).toEqual([
      { label: 'Then', handle: 'thenOutput' },
      { label: 'Else', handle: 'elseOutput' },
    ]);
    expect(container.querySelectorAll('.react-flow__handle')).toHaveLength(4);
  });
});

describe('CustomNode after a run', () => {
  const outcomes = (data: Record<string, unknown>) => {
    const node = convertNodeToReactFlow(IfNode, 'n1', at);
    node.data = { ...node.data, ...data };
    const container = renderNode(node);
    const labels = (selector: string) =>
      Array.from(container.querySelectorAll(selector)).map((row) => row.textContent);
    return { taken: labels('.node-row--taken'), notTaken: labels('.node-row--not-taken') };
  };

  it('marks the output row taken and steps the others back, leaving the inputs alone', () => {
    expect(outcomes({ takenBranch: 'elseOutput' })).toEqual({
      taken: ['Else'],
      notTaken: ['Then'],
    });
  });

  it('does the same under renderNodeContent', () => {
    expect(outcomes({ takenBranch: 'thenOutput', renderNodeContent: () => 'mine' })).toEqual({
      taken: ['Then'],
      notTaken: ['Else'],
    });
  });

  it('marks nothing before a run, or when the port taken is gone', () => {
    expect(outcomes({})).toEqual({ taken: [], notTaken: [] });
    expect(outcomes({ takenBranch: 'case_9' })).toEqual({ taken: [], notTaken: [] });
  });
});

describe('CustomNode on an ordinary node', () => {
  it('is left whole to renderNodeContent', () => {
    const node = convertNodeToReactFlow(PlainNode, 'n1', at);
    node.data = { ...node.data, renderNodeContent: () => <div className="mine">mine</div> };
    const container = renderNode(node);

    expect(container.querySelector('.mine')).not.toBeNull();
    expect(container.querySelectorAll('.node-row')).toHaveLength(0);
  });

  it('keeps the rectangle with no rows', () => {
    const container = renderNode(convertNodeToReactFlow(PlainNode, 'n1', at));

    expect(container.querySelectorAll('.node-row')).toHaveLength(0);
    expect(container.querySelector('.node-content--branch')).toBeNull();
    expect(container.querySelector('.node-type')?.textContent).toBe('test.plain');
  });
});
