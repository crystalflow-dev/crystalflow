import { useState, useCallback, useEffect, useRef } from 'react';
import {
  Node as ReactFlowNode,
  Edge,
  NodeChange,
  EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
  Connection,
} from '@xyflow/react';
import { PortDefinition } from '@crystalflow/types';
import { NodeConstructor, Workflow } from '@crystalflow/core';
import { connectionsToEdges } from '../utils/connectionConverter';

/**
 * Hook for managing React Flow state (nodes, edges, selection)
 *
 * Edges are synced between React Flow and workflow:
 * - React Flow manages edge state for UI interactions
 * - Workflow stores connections as source of truth
 * - Changes propagate in both directions
 */
export function useReactFlowState(workflow: Workflow | null, version?: number) {
  const [nodes, setNodes] = useState<ReactFlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [clickedNode, setClickedNode] = useState<ReactFlowNode | null>(null);
  // Every id seen so far. A ref, so that generateNodeId knows of a load or a drop before the next render
  const takenIds = useRef(new Set<string>());

  // The node as it is now, not as it was when clicked: editing it can change its outputs
  const selectedNode = clickedNode && (nodes.find((n) => n.id === clickedNode.id) ?? clickedNode);

  // Sync edges from workflow connections whenever workflow changes
  useEffect(() => {
    if (!workflow) {
      setEdges([]);
      return;
    }
    const derivedEdges = connectionsToEdges(workflow.connections);
    setEdges(derivedEdges);
  }, [workflow, version]); // version forces re-sync when workflow mutates

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      changes.forEach((change) => {
        if (change.type === 'add') takenIds.current.add(change.item.id);
      });

      setNodes((nds) => {
        // Apply changes to get new node list
        const newNodes = applyNodeChanges(changes, nds);

        // Sync node deletions with workflow
        if (workflow) {
          changes.forEach((change) => {
            if (change.type === 'remove') {
              workflow.removeNode(change.id);
            }
          });
        }

        return newNodes;
      });
    },
    [workflow]
  );

  // Handle edge changes in React Flow (deletions, selections, etc.)
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      setEdges((eds) => {
        const newEdges = applyEdgeChanges(changes, eds);

        // Sync edge deletions with workflow
        if (workflow) {
          changes.forEach((change) => {
            if (change.type === 'remove') {
              // Find and remove the connection from workflow
              const connection = Array.from(workflow.connections.values()).find(
                (conn) => conn.id === change.id
              );
              if (connection) {
                workflow.removeConnection(connection.id);
              }
            }
          });
        }

        return newEdges;
      });
    },
    [workflow]
  );

  // onConnect now handled by parent (WorkflowBuilder) which updates workflow
  const onConnect = useCallback((_connection: Connection) => {
    // No-op - parent handles this via workflow.connect()
  }, []);

  const onNodeClick = useCallback((_event: React.MouseEvent, node: ReactFlowNode) => {
    setClickedNode(node);
  }, []);

  const onPaneClick = useCallback(() => {
    setClickedNode(null);
  }, []);

  const addNode = useCallback((node: ReactFlowNode) => {
    takenIds.current.add(node.id);
    setNodes((nds) => [...nds, node]);
  }, []);

  const updateNode = useCallback((nodeId: string, updates: Record<string, unknown>) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== nodeId) return n;

        const updatedData = { ...n.data, ...updates };

        // If the node has a nodeClass with getOutputs(), recalculate dynamic outputs
        if (updatedData.nodeClass && typeof updatedData.nodeClass === 'function') {
          try {
            // Create a temporary instance with updated properties
            const tempInstance = new (updatedData.nodeClass as NodeConstructor)(
              `temp-${Date.now()}`
            );

            // Apply all current properties to the instance
            Object.keys(updatedData.properties || {}).forEach((key) => {
              if (updatedData[key] !== undefined) {
                tempInstance[key] = updatedData[key];
              }
            });

            // Check if node has dynamic outputs (getOutputs method)
            if (typeof tempInstance.getOutputs === 'function') {
              const dynamicOutputs = tempInstance.getOutputs();
              // Convert to outputs object
              const outputs: Record<string, PortDefinition> = {};
              dynamicOutputs.forEach((port) => {
                outputs[port.id] = port;
              });

              updatedData.outputs = outputs;
            }
          } catch (error) {
            console.warn('Failed to recalculate dynamic outputs:', error);
          }
        }

        return { ...n, data: updatedData };
      })
    );
  }, []);

  const clearWorkflow = useCallback(() => {
    setNodes([]);
    // edges are derived from workflow, no need to clear
    setClickedNode(null);
  }, []);

  const loadWorkflow = useCallback((newNodes: ReactFlowNode[]) => {
    newNodes.forEach((node) => takenIds.current.add(node.id));
    setNodes(newNodes);
    // edges are derived from workflow, no need to load
    setClickedNode(null);
  }, []);

  const generateNodeId = useCallback(() => {
    let n = 1;
    while (takenIds.current.has(`node-${n}`)) n++;
    const id = `node-${n}`;
    takenIds.current.add(id);
    return id;
  }, []);

  return {
    // State
    nodes,
    edges,
    selectedNode,

    // Event handlers
    onNodesChange,
    onEdgesChange,
    onConnect,
    onNodeClick,
    onPaneClick,

    // Actions
    addNode,
    updateNode,
    clearWorkflow,
    loadWorkflow,
    generateNodeId,
  };
}
