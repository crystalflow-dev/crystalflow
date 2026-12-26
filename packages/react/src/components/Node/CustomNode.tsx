import React, { useEffect, useMemo, useRef } from 'react';
import { Handle, Position, NodeProps, useNodeId, useUpdateNodeInternals } from '@xyflow/react';
import { NodeExecutionStatus, PortDefinition, PropertyDefinition } from '@crystalflow/types';
import { NodeConstructor } from '@crystalflow/core';
import { ExecutionPreview } from './ExecutionPreview';

/**
 * Custom node data
 * Note: We extend ReactFlow's node system, not replace it
 */
export interface CustomNodeData {
  label: string;
  type: string;
  category?: string;
  description?: string;
  icon?: string;
  color?: string;
  /** The node chooses which of its outputs runs, as an If or a Switch does */
  branching?: boolean;
  inputs?: Record<string, PortDefinition>;
  outputs?: Record<string, PortDefinition>;
  properties?: Record<string, PropertyDefinition>;
  nodeClass?: NodeConstructor;
  renderNodeContent?: (data: CustomNodeData) => React.ReactNode;
  // Execution state
  executionStatus?: NodeExecutionStatus;
  executionOutputs?: Record<string, unknown>;
  /** The labels of the run for outputs whose port can change meaning; the current ones name the rest */
  executionOutputLabels?: Record<string, string>;
  /** The output port a control flow node chose in the last run */
  takenBranch?: string;
  [key: string]: unknown;
}

/**
 * CustomNode component
 *
 * Extends ReactFlow's node system with our decorator metadata.
 * Uses ReactFlow's styling system and components.
 *
 * Features:
 * - Built on ReactFlow's node foundation
 * - Renders handles based on @Input/@Output decorators
 * - Supports ReactFlow's className and style props
 * - Leverages ReactFlow's selection and state management
 * - Supports custom node content rendering via renderNodeContent
 */

const BranchMark = () => (
  <svg
    className="node-branch-mark"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 8h3.5" />
    <path d="M5.5 8c3 0 3-4.5 6-4.5H14" />
    <path d="M5.5 8c3 0 3 4.5 6 4.5H14" />
  </svg>
);

interface PortRowsProps {
  ports: [string, PortDefinition][];
  side: 'input' | 'output';
  /** The port the last run left by; the other rows step back */
  taken?: string;
}

const PortRows = ({ ports, side, taken }: PortRowsProps) => {
  const nodeId = useNodeId();
  const updateNodeInternals = useUpdateNodeInternals();
  const portIds = JSON.stringify(ports.map(([key]) => key));
  const measuredPortIds = useRef(portIds);

  // React Flow measures the handles again only when the node changes size, which it does not when
  // ports are renamed or change places; their edges would be left behind
  useEffect(() => {
    if (!nodeId || measuredPortIds.current === portIds) return;
    measuredPortIds.current = portIds;
    updateNodeInternals(nodeId);
  }, [nodeId, portIds, updateNodeInternals]);

  // A port that is gone, such as a Switch case removed since the run, marks nothing
  const hasTaken = ports.some(([key]) => key === taken);
  const outcome = (key: string) => {
    if (!hasTaken) return '';
    return key === taken ? ' node-row--taken' : ' node-row--not-taken';
  };

  return (
    <div className={`node-rows node-rows--${side}s`}>
      {ports.map(([key, port]) => (
        <div
          key={key}
          className={`node-row node-row--${side}${outcome(key)}`}
          title={port.description}
        >
          <span className="node-row-label">{port.label || key}</span>
          <Handle
            type={side === 'input' ? 'target' : 'source'}
            position={side === 'input' ? Position.Left : Position.Right}
            id={key}
            title={`${port.label || key} (${port.type})`}
          />
        </div>
      ))}
    </div>
  );
};

interface CustomBranchNodeProps {
  content: React.ReactNode;
  taken?: string;
  inputs: [string, PortDefinition][];
  outputs: [string, PortDefinition][];
}

/**
 * A node that chooses a branch, under renderNodeContent: the builder's content stands where the
 * header would, and the rows stay, because the handles live on them.
 */
const CustomBranchNode = ({ content, taken, inputs, outputs }: CustomBranchNodeProps) => (
  <div className="node-branch-custom">
    <div className="node-branch-custom-content">{content}</div>
    {inputs.length > 0 && <PortRows ports={inputs} side="input" />}
    {outputs.length > 0 && <PortRows ports={outputs} side="output" taken={taken} />}
  </div>
);

interface NodeContentProps {
  data: CustomNodeData;
  inputs: [string, PortDefinition][];
  outputs: [string, PortDefinition][];
}

/**
 * The built-in look: each port is a named row with its handle on it, so a wire is seen to leave
 * from the port it belongs to. A run's outputs go last, so showing them moves no handle.
 */
const NodeContent = ({ data, inputs, outputs }: NodeContentProps) => (
  <div
    className={`node-content ${data.branching ? 'node-content--branch ' : ''}${data.executionStatus ? `execution-${data.executionStatus}` : ''}`}
    data-category={data.category}
    style={{ '--node-color': data.color } as React.CSSProperties}
  >
    <div className="node-header">
      {data.branching && <BranchMark />}
      {data.icon && <span className="node-icon">{data.icon}</span>}
      <span className="node-label">{data.label}</span>
      {data.branching && <span className="node-header-type">{data.type}</span>}
    </div>
    {!data.branching && (
      <div className="node-body">
        <div className="node-type">{data.type}</div>
      </div>
    )}
    {inputs.length > 0 && <PortRows ports={inputs} side="input" />}
    {outputs.length > 0 && <PortRows ports={outputs} side="output" taken={data.takenBranch} />}
    {data.executionOutputs && Object.keys(data.executionOutputs).length > 0 && (
      <div className="node-body">
        <ExecutionPreview
          outputs={data.executionOutputs}
          labels={data.executionOutputLabels}
          ports={data.outputs}
        />
      </div>
    )}
  </div>
);

export const CustomNode: React.FC<NodeProps> = ({ data }) => {
  // Type assert data to our CustomNodeData interface
  const nodeData = data as CustomNodeData;
  const inputs = nodeData.inputs ? Object.entries(nodeData.inputs) : [];
  const outputs = nodeData.outputs ? Object.entries(nodeData.outputs) : [];

  // Memoize the builder's content with explicit dependencies on execution state
  // This ensures the component re-renders when execution status or outputs change
  const renderedContent = useMemo(() => {
    return nodeData.renderNodeContent?.(nodeData);
  }, [
    nodeData.renderNodeContent,
    nodeData.executionStatus,
    nodeData.executionOutputs,
    nodeData.executionOutputLabels,
    nodeData.takenBranch,
    nodeData.label,
    nodeData.type,
    nodeData.category,
    nodeData.description,
    nodeData.icon,
    nodeData.color,
  ]);

  if (!nodeData.renderNodeContent) {
    return <NodeContent data={nodeData} inputs={inputs} outputs={outputs} />;
  }

  if (nodeData.branching) {
    return (
      <CustomBranchNode
        content={renderedContent}
        taken={nodeData.takenBranch}
        inputs={inputs}
        outputs={outputs}
      />
    );
  }

  // The builder's own content on an ordinary node: bare handles spread down its sides
  return (
    <>
      {/* Input Handles */}
      {inputs.map(([key, port], index) => {
        const portDef = port as PortDefinition;
        const position = inputs.length > 1 ? ((index + 1) * 100) / (inputs.length + 1) : 50;
        return (
          <Handle
            key={key}
            type="target"
            position={Position.Left}
            id={key}
            style={{ top: `${position}%` }}
            title={`${portDef.label || key} (${portDef.type})`}
          />
        );
      })}

      {/* Node Content */}
      {renderedContent}

      {/* Output Handles */}
      {outputs.map(([key, port], index) => {
        const portDef = port as PortDefinition;
        const position = outputs.length > 1 ? ((index + 1) * 100) / (outputs.length + 1) : 50;
        return (
          <Handle
            key={key}
            type="source"
            position={Position.Right}
            id={key}
            style={{ top: `${position}%` }}
            title={`${portDef.label || key} (${portDef.type})`}
          />
        );
      })}
    </>
  );
};

CustomNode.displayName = 'CustomNode';
