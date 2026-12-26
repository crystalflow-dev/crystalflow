/**
 * @jest-environment jsdom
 */
import 'reflect-metadata';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Node, SwitchNode, defineNode, Input, Output } from '@crystalflow/core';
import { PropertyPanel } from '../components/PropertyPanel';
import { useReactFlowState } from '../hooks';
import { convertNodeToReactFlow } from '../utils/nodeConverter';

@defineNode({ type: 'test.charge', label: 'Charge', category: 'Test', autoRegister: false })
class ChargeNode extends Node {
  @Input({ type: 'number', label: 'Amount', description: 'In cents' })
  amount?: number;

  @Input({ type: 'string', label: '' })
  currency?: string;

  @Output({ type: 'object', label: 'Receipt', description: 'What the bank answered' })
  receipt?: object;

  execute() {}
}

@defineNode({ type: 'test.source', label: 'Source', category: 'Test', autoRegister: false })
class SourceNode extends Node {
  @Output({ type: 'any', label: 'Out' })
  out?: unknown;

  execute() {}
}

@defineNode({ type: 'test.sink', label: 'Sink', category: 'Test', autoRegister: false })
class SinkNode extends Node {
  @Input({ type: 'any', label: 'In' })
  in?: unknown;

  execute() {}
}

const at = { x: 0, y: 0 };

const portsIn = (title: 'Inputs' | 'Outputs') =>
  within(screen.getByRole('list', { name: title }))
    .getAllByRole('listitem')
    .map((item) => ({
      label: item.querySelector('.property-port__label')?.textContent,
      type: item.querySelector('.property-port__type')?.textContent,
      description: item.querySelector('.property-port__description')?.textContent,
    }));

describe('PropertyPanel ports', () => {
  it('lists each port with its label, or its id without one, its type and its description', () => {
    render(<PropertyPanel node={convertNodeToReactFlow(ChargeNode, 'n1', at)} />);

    expect(portsIn('Inputs')).toEqual([
      { label: 'Amount', type: 'number', description: 'In cents' },
      { label: 'currency', type: 'string', description: undefined },
    ]);
    expect(portsIn('Outputs')).toEqual([
      { label: 'Receipt', type: 'object', description: 'What the bank answered' },
    ]);
  });

  it('shows no group for the side on which a node has no port', () => {
    const { rerender } = render(
      <PropertyPanel node={convertNodeToReactFlow(SourceNode, 'n1', at)} />
    );
    expect(screen.queryByText('Inputs')).toBeNull();
    expect(portsIn('Outputs')).toHaveLength(1);

    rerender(<PropertyPanel node={convertNodeToReactFlow(SinkNode, 'n2', at)} />);
    expect(portsIn('Inputs')).toHaveLength(1);
    expect(screen.queryByText('Outputs')).toBeNull();
  });

  it('folds a group, and says so to assistive technology', () => {
    render(<PropertyPanel node={convertNodeToReactFlow(SourceNode, 'n1', at)} />);
    const header = screen.getByRole('button', { name: 'Outputs' });
    expect(header.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Outputs' })).toBeNull();
  });
});

describe('PropertyPanel on the selected node of the builder', () => {
  // The panel wired to the canvas state as WorkflowBuilder wires it
  const Harness = () => {
    const { nodes, selectedNode, addNode, onNodeClick, updateNode } = useReactFlowState(null);
    return (
      <>
        <button onClick={() => addNode(convertNodeToReactFlow(SwitchNode, 'n1', at))}>add</button>
        <button onClick={(event) => onNodeClick(event, nodes[0])}>select</button>
        {selectedNode && (
          <PropertyPanel
            node={selectedNode}
            onUpdate={(updates) => updateNode(selectedNode.id, updates)}
          />
        )}
      </>
    );
  };

  it('follows the cases of a Switch as they are edited', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('add'));
    fireEvent.click(screen.getByText('select'));
    const labels = () => portsIn('Outputs').map((port) => port.label);
    expect(labels()).toEqual(['Default']);

    const input = screen.getByPlaceholderText('Enter value and press Enter');
    for (const value of ['paid', 'unpaid']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    expect(labels()).toEqual(['paid', 'unpaid', 'Default']);

    fireEvent.click(screen.getAllByTitle('Remove item')[0]);
    expect(labels()).toEqual(['unpaid', 'Default']);
  });
});
