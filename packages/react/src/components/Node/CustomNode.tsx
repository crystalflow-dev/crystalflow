import React, { useMemo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';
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
  // A port that is gone, such as a Switch case removed since the run, marks nothing
  const hasTaken = ports.some(([key]) => key === taken);
  const outcome = (key: string) => {
    if (!hasTaken) return '';
    return key === taken ? ' node-row--taken' : ' node-row--not-taken';
  };

  return (
    <div className={`node-rows node-rows--${side}s`}>
      {ports.map(([key, port]) => (
        <div key={key} className={`node-row node-row--${side}${outcome(key)}`}>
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

interface BranchNodeContentProps {
  data: CustomNodeData;
  inputs: [string, PortDefinition][];
  outputs: [string, PortDefinition][];
}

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

/**
 * A node that chooses a branch: each port is a named row with its handle on it,
 * so a wire is seen to leave from the branch it belongs to.
 */
const BranchNodeContent = ({ data, inputs, outputs }: BranchNodeContentProps) => (
  <div
    className={`node-content node-content--branch ${data.executionStatus ? `execution-${data.executionStatus}` : ''}`}
    data-category={data.category}
    style={{ '--node-color': data.color } as React.CSSProperties}
  >
    <div className="node-header">
      <BranchMark />
      {data.icon && <span className="node-icon">{data.icon}</span>}
      <span className="node-label">{data.label}</span>
      <span className="node-header-type">{data.type}</span>
    </div>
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

/**
 * Default node content renderer
 */
const defaultRenderNodeContent = (data: CustomNodeData): React.ReactNode => (
  <div
    className={`node-content ${data.executionStatus ? `execution-${data.executionStatus}` : ''}`}
    data-category={data.category}
    style={{ '--node-color': data.color } as React.CSSProperties}
  >
    <div className="node-header">
      {data.icon && <span className="node-icon">{data.icon}</span>}
      <span className="node-label">{data.label}</span>
    </div>
    <div className="node-body">
      <div className="node-type">{data.type}</div>
      <ExecutionPreview
        outputs={data.executionOutputs}
        labels={data.executionOutputLabels}
        ports={data.outputs}
      />
    </div>
  </div>
);

export const CustomNode: React.FC<NodeProps> = ({ data }) => {
  // Type assert data to our CustomNodeData interface
  const nodeData = data as CustomNodeData;
  const inputs = nodeData.inputs ? Object.entries(nodeData.inputs) : [];
  const outputs = nodeData.outputs ? Object.entries(nodeData.outputs) : [];
  const renderContent = nodeData.renderNodeContent || defaultRenderNodeContent;

  // The preview falls back to these. Compared as text, since every property edit rebuilds outputs
  const portLabels =
    nodeData.executionOutputs && JSON.stringify(outputs.map(([key, port]) => [key, port.label]));

  // Memoize the rendered content with explicit dependencies on execution state
  // This ensures the component re-renders when execution status or outputs change
  const renderedContent = useMemo(() => {
    if (nodeData.branching && !nodeData.renderNodeContent) return null;
    return renderContent(nodeData);
  }, [
    renderContent,
    nodeData.branching,
    nodeData.renderNodeContent,
    nodeData.executionStatus,
    nodeData.executionOutputs,
    nodeData.executionOutputLabels,
    portLabels,
    nodeData.takenBranch,
    nodeData.label,
    nodeData.type,
    nodeData.category,
    nodeData.description,
    nodeData.icon,
    nodeData.color,
  ]);

  if (nodeData.branching) {
    const ports = {
      inputs: inputs as [string, PortDefinition][],
      outputs: outputs as [string, PortDefinition][],
    };
    return nodeData.renderNodeContent ? (
      <CustomBranchNode content={renderedContent} taken={nodeData.takenBranch} {...ports} />
    ) : (
      <BranchNodeContent data={nodeData} {...ports} />
    );
  }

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
