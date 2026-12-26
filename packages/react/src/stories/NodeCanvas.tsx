import { ReactFlow, ReactFlowProvider, type Edge, type Node } from '@xyflow/react';
import { CustomNode } from '../components/Node/CustomNode';
import { componentStyles, globalStyles } from '../styles/cssInJs';
import { customThemeVariables, themeToCSSVariables, type Theme } from '../types/theme';

const nodeTypes = { custom: CustomNode };

export interface NodeCanvasProps {
  nodes: Node[];
  edges?: Edge[];
  theme: Theme;
}

/**
 * Nodes on a themed canvas, as the builder draws them
 */
export const NodeCanvas = ({ nodes, edges, theme }: NodeCanvasProps) => (
  <div
    data-theme={theme.mode}
    style={
      {
        height: '100vh',
        background: 'var(--color-bg-primary)',
        ...themeToCSSVariables(theme),
        ...customThemeVariables(theme),
      } as React.CSSProperties
    }
  >
    <style>{globalStyles}</style>
    <style>{componentStyles}</style>
    <ReactFlowProvider>
      <ReactFlow defaultNodes={nodes} defaultEdges={edges} nodeTypes={nodeTypes} fitView />
    </ReactFlowProvider>
  </div>
);
