/**
 * useExecutionVisuals Hook
 *
 * Subscribes to core execution state events and transforms them into
 * React Flow visual states for nodes and edges.
 *
 * This hook bridges the framework-agnostic core execution state with
 * React Flow's visual representation.
 */

import 'reflect-metadata';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Node as ReactFlowNode } from '@xyflow/react';
import { Executor, Connection, ExecutionContext, Node as WorkflowNode } from '@crystalflow/core';
import {
  ExecutionState,
  ConnectionExecutionState,
  NodeExecutionStatus,
  PortDefinition,
} from '@crystalflow/types';

/**
 * Edge visual state for React Flow
 */
export interface EdgeVisualState {
  isActive: boolean;
  isCompleted: boolean;
  /** The connection belongs to a branch the run did not take */
  isSkipped?: boolean;
  animationDelay?: number;
}

/**
 * Node visual data for React Flow
 */
export interface NodeVisualData {
  executionStatus: NodeExecutionStatus;
  outputs?: Record<string, unknown>;
  /** The labels in that run of the outputs whose port can change meaning, by port ID */
  outputLabels?: Record<string, string>;
  isCurrentlyExecuting?: boolean;
  /** The output port a control flow node chose, once the node has succeeded */
  takenBranch?: string;
}

/**
 * React Flow execution state
 */
export interface ReactFlowExecutionState {
  edgeStates: Map<string, EdgeVisualState>;
  nodeVisualData: Map<string, NodeVisualData>;
  executionProgress: { current: number; total: number };
  isExecuting: boolean;
  reset: () => void; // Manual reset function
}

/**
 * Hook options
 */
export interface UseExecutionVisualsOptions {
  /** Whether to auto-reset visual state after execution completes (default: false) */
  autoReset?: boolean;
  /** Delay in ms before auto-reset (default: 3000) */
  autoResetDelay?: number;
  /**
   * How long (ms) to display a node in 'queued' state before showing 'running'.
   * This is the visual pacing delay that was previously baked into the core executor.
   * Set to 0 to disable (default: 0). Recommended: 120ms for good UX.
   */
  nodeTransitionDelay?: number;
  /**
   * Minimum duration (ms) to display a connection as active.
   * Ensures the animated edge is visible even for very fast data transfers.
   * Set to 0 to disable (default: 0). Recommended: 100ms for good UX.
   */
  connectionActiveDuration?: number;
}

/** The branch a control flow node took, with the labels its port had: on the canvas, in the engine */
interface TakenBranch {
  port: string;
  labels: (string | undefined)[];
}

const canvasPorts = (node?: ReactFlowNode) =>
  node?.data.outputs as Record<string, PortDefinition> | undefined;

/**
 * Whether the port still stands for the branch taken. Either label will do: an app may rename a port
 * on the canvas, and a label may depend on what the node received. With neither known, it does.
 */
const isStillTaken = (node: ReactFlowNode, { port, labels }: TakenBranch): boolean => {
  const ports = canvasPorts(node);
  return !ports || labels.length === 0 || labels.includes(ports[port]?.label);
};

/**
 * The labels of the ports whose meaning an edit can change, such as the cases of a Switch, which are
 * numbered. The ports a class declares are left out: they keep their meaning, so the canvas names them.
 */
const dynamicLabels = (node: WorkflowNode): Record<string, string> => {
  const declared: PortDefinition[] = Reflect.getMetadata('node:outputs', node.constructor) || [];
  return Object.fromEntries(
    node
      .getOutputs()
      .filter(({ id, label }) => !declared.some((port) => port.id === id && port.label === label))
      .map(({ id, label }) => [id, label || id])
  );
};

/**
 * useExecutionVisuals Hook
 *
 * Subscribes to executor events and provides visual state for React Flow.
 *
 * @param executor - The executor instance to monitor
 * @param nodes - React Flow nodes (for ID mapping)
 * @param connections - Workflow connections (for edge ID mapping)
 * @param options - Configuration options
 *
 * @example
 * ```tsx
 * const { edgeStates, nodeVisualData, isExecuting } = useExecutionVisuals(
 *   executor,
 *   nodes,
 *   workflow.connections,
 *   { autoReset: true, autoResetDelay: 3000 }
 * );
 *
 * // Use in edge styling
 * const styledEdges = edges.map(edge => ({
 *   ...edge,
 *   className: edgeStates.get(edge.id)?.isActive ? 'edge-active' : undefined
 * }));
 *
 * // Use in node data
 * const styledNodes = nodes.map(node => ({
 *   ...node,
 *   data: {
 *     ...node.data,
 *     executionStatus: nodeVisualData.get(node.id)?.executionStatus || 'idle'
 *   }
 * }));
 * ```
 */
export function useExecutionVisuals(
  executor: Executor | null,
  nodes: ReactFlowNode[],
  connections: ReadonlyMap<string, Connection>,
  options: UseExecutionVisualsOptions = {},
  version?: number
): ReactFlowExecutionState {
  const {
    autoReset = false,
    autoResetDelay = 3000,
    nodeTransitionDelay = 0,
    connectionActiveDuration = 0,
  } = options;

  // State
  const [executionState, setExecutionState] = useState<ExecutionState | null>(null);
  const [activeConnectionIds, setActiveConnectionIds] = useState<Set<string>>(new Set());
  const [completedConnectionIds, setCompletedConnectionIds] = useState<Set<string>>(new Set());

  // The branch each control flow node chose in the current run, by node ID. Its labels are kept
  // because a port ID can move to another branch: removing a Switch case renumbers the ones after it.
  const [takenBranches, setTakenBranches] = useState<Map<string, TakenBranch>>(new Map());
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const currentRun = useRef<string | null>(null);
  // The nodes of the current run, as the canvas showed them at its start and as the engine has them
  const startNodes = useRef<ReactFlowNode[]>([]);
  const engineNodes = useRef<Map<string, WorkflowNode>>(new Map());
  // The labels each node had before it ran: it can be edited while it runs
  const labelsAtStart = useRef<Map<string, Record<string, string>>>(new Map());
  // Keyed by the outputs themselves, so that paced states never show them with labels of another run
  const labelsOfOutputs = useRef(new WeakMap<Record<string, unknown>, Record<string, string>>());

  // Refs for pacing logic (stable across renders)
  const stateQueue = useRef<ExecutionState[]>([]);
  const isProcessingQueue = useRef(false);
  const queueTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastQueuedAppliedAt = useRef<number | null>(null);
  const connectionActivatedAt = useRef<Map<string, number>>(new Map());
  const pendingCompletions = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const nodeTransitionDelayRef = useRef(nodeTransitionDelay);
  nodeTransitionDelayRef.current = nodeTransitionDelay;

  // Build connection-to-edge ID map from workflow connections
  // Each workflow connection maps to a React Flow edge ID
  const connectionToEdgeId = useMemo(() => {
    const map = new Map<string, string>();
    connections.forEach((conn) => {
      // Use the same key format as the executor uses for connection tracking
      const connKey = `${conn.sourceNodeId}-${conn.sourcePort}-${conn.targetNodeId}-${conn.targetPort}`;
      // Edge ID is the connection ID itself
      map.set(connKey, conn.id);
    });
    return map;
  }, [connections, version]); // Add version to dependencies

  // Process queued state updates with optional delay between queued→running transitions.
  //
  // The Executor awaits emitAsync() between each onStateChange, so states arrive one at a
  // time — the queue never has multiple items when we first check. We therefore track *when*
  // a queued-state was applied and delay the *next* arriving state by the remaining hold
  // time, giving React time to paint the "queued" visual before transitioning to "running".
  const flushStateQueue = useCallback(() => {
    if (isProcessingQueue.current || stateQueue.current.length === 0) return;
    isProcessingQueue.current = true;

    const processNext = () => {
      const state = stateQueue.current.shift();
      if (!state) {
        isProcessingQueue.current = false;
        return;
      }

      const delay = nodeTransitionDelayRef.current;

      // If we recently applied a queued-state, hold the next update until the
      // visual has been visible long enough — even if it arrived immediately.
      if (delay > 0 && lastQueuedAppliedAt.current !== null) {
        const remaining = delay - (Date.now() - lastQueuedAppliedAt.current);
        if (remaining > 0) {
          stateQueue.current.unshift(state);
          queueTimer.current = setTimeout(() => {
            lastQueuedAppliedAt.current = null;
            processNext();
          }, remaining);
          return; // isProcessingQueue stays true; new arrivals just queue up
        }
        lastQueuedAppliedAt.current = null;
      }

      setExecutionState(state);

      // Record when a queued-node state is applied so the next update can be held
      if (delay > 0) {
        const hasQueuedNodes = [...state.nodeStates.values()].some((s) => s === 'queued');
        if (hasQueuedNodes) {
          lastQueuedAppliedAt.current = Date.now();
        }
      }

      // Process next state via macrotask so React can commit this render first
      if (stateQueue.current.length > 0) {
        queueTimer.current = setTimeout(processNext, 0);
      } else {
        isProcessingQueue.current = false;
      }
    };

    processNext();
  }, []);

  // Drop everything the paced replay still holds, so that it cannot draw over a reset or a new run
  const cancelPendingVisuals = useCallback(() => {
    clearTimeout(queueTimer.current);
    stateQueue.current = [];
    isProcessingQueue.current = false;
    lastQueuedAppliedAt.current = null;
    pendingCompletions.current.forEach((timer) => clearTimeout(timer));
    pendingCompletions.current.clear();
  }, []);

  // Manual reset function (exported for external control)
  const reset = useCallback(() => {
    cancelPendingVisuals();
    setExecutionState(null);
    setActiveConnectionIds(new Set());
    setCompletedConnectionIds(new Set());
  }, [cancelPendingVisuals]);

  // Subscribe to execution state changes
  useEffect(() => {
    if (!executor) return;

    const handleStateChange = (state: ExecutionState) => {
      // A run that a newer one overlaps still reports its end: it must not be drawn over the newer
      if (currentRun.current && state.executionId !== currentRun.current) return;
      state.nodeOutputs.forEach((outputs, nodeId) => {
        const labels = labelsAtStart.current.get(nodeId);
        if (labels && !labelsOfOutputs.current.has(outputs)) {
          labelsOfOutputs.current.set(outputs, labels);
        }
      });
      stateQueue.current.push(state);
      flushStateQueue();
    };

    const handleConnectionActive = (connection: ConnectionExecutionState) => {
      // Map connection to React Flow edge ID using workflow connections
      const connKey = `${connection.sourceNodeId}-${connection.sourcePort}-${connection.targetNodeId}-${connection.targetPort}`;
      const edgeId = connectionToEdgeId.get(connKey);

      if (edgeId) {
        connectionActivatedAt.current.set(edgeId, Date.now());
        setActiveConnectionIds((prev) => new Set(prev).add(edgeId));
      }
    };

    const handleConnectionComplete = (connection: ConnectionExecutionState) => {
      // A node receives its inputs after onNodeStart, and its ports may depend on them
      const target = engineNodes.current.get(connection.targetNodeId);
      if (target) labelsAtStart.current.set(target.id, dynamicLabels(target));

      // Map connection to React Flow edge ID using workflow connections
      const connKey = `${connection.sourceNodeId}-${connection.sourcePort}-${connection.targetNodeId}-${connection.targetPort}`;
      const edgeId = connectionToEdgeId.get(connKey);

      if (edgeId) {
        // Cancel any previously scheduled completion for this edge
        const existingTimer = pendingCompletions.current.get(edgeId);
        if (existingTimer !== undefined) clearTimeout(existingTimer);

        const activatedAt = connectionActivatedAt.current.get(edgeId) ?? Date.now();
        const elapsed = Date.now() - activatedAt;
        const remaining = Math.max(0, connectionActiveDuration - elapsed);

        // Delay completion if the edge hasn't been visible long enough
        const completeEdge = () => {
          pendingCompletions.current.delete(edgeId);
          setActiveConnectionIds((prev) => {
            const next = new Set(prev);
            next.delete(edgeId);
            return next;
          });
          setCompletedConnectionIds((prev) => new Set(prev).add(edgeId));
        };

        if (remaining > 0) {
          const timer = setTimeout(completeEdge, remaining);
          pendingCompletions.current.set(edgeId, timer);
        } else {
          completeEdge();
        }
      }
    };

    const handleBeforeExecute = (context: ExecutionContext) => {
      reset();
      currentRun.current = context.executionId;
      startNodes.current = nodesRef.current;
      engineNodes.current.clear();
      setTakenBranches(new Map());
    };

    const handleNodeStart = (nodeId: string, node: WorkflowNode) => {
      engineNodes.current.set(nodeId, node);
      labelsAtStart.current.set(nodeId, dynamicLabels(node));
    };

    const handleBranchEnter = (nodeId: string, branchId: string) => {
      const shown = canvasPorts(startNodes.current.find((node) => node.id === nodeId))?.[branchId];
      const evaluated = engineNodes.current
        .get(nodeId)
        ?.getOutputs()
        .find((port) => port.id === branchId);
      const labels = [shown, evaluated].filter((port) => port !== undefined).map((p) => p.label);
      setTakenBranches((prev) => new Map(prev).set(nodeId, { port: branchId, labels }));
    };

    // Subscribe to events
    executor.on('beforeExecute', handleBeforeExecute);
    executor.on('onNodeStart', handleNodeStart);
    executor.on('onBranchEnter', handleBranchEnter);
    executor.on('onStateChange', handleStateChange);
    executor.on('onConnectionActive', handleConnectionActive);
    executor.on('onConnectionComplete', handleConnectionComplete);

    // Cleanup
    return () => {
      executor.off('beforeExecute', handleBeforeExecute);
      executor.off('onNodeStart', handleNodeStart);
      executor.off('onBranchEnter', handleBranchEnter);
      executor.off('onStateChange', handleStateChange);
      executor.off('onConnectionActive', handleConnectionActive);
      executor.off('onConnectionComplete', handleConnectionComplete);
      cancelPendingVisuals();
    };
  }, [
    executor,
    connectionToEdgeId,
    connectionActiveDuration,
    flushStateQueue,
    cancelPendingVisuals,
    reset,
  ]);

  // Auto-reset after execution completes
  useEffect(() => {
    if (!autoReset || !executionState) return undefined;

    if (!executionState.isExecuting) {
      const timeout = setTimeout(reset, autoResetDelay);

      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [autoReset, autoResetDelay, executionState, completedConnectionIds.size, reset]);

  // Transform core state to React Flow visual state
  // Note: edgeStates no longer needs edges prop - we track all active/completed edge IDs from events
  const edgeStates = useMemo(() => {
    const states = new Map<string, EdgeVisualState>();

    // Add states for all active and completed connections
    activeConnectionIds.forEach((edgeId) => {
      states.set(edgeId, { isActive: true, isCompleted: false });
    });

    completedConnectionIds.forEach((edgeId) => {
      if (!states.has(edgeId)) {
        states.set(edgeId, { isActive: false, isCompleted: true });
      }
    });

    // Read from the paced state, so that a wire dims together with its nodes at the end of the run
    executionState?.connectionStates.forEach((connection, connKey) => {
      const edgeId = connectionToEdgeId.get(connKey);
      if (edgeId && connection.state === 'skipped' && !states.has(edgeId)) {
        states.set(edgeId, { isActive: false, isCompleted: false, isSkipped: true });
      }
    });

    return states;
  }, [activeConnectionIds, completedConnectionIds, executionState, connectionToEdgeId]);

  const nodeVisualData = useMemo(() => {
    const data = new Map<string, NodeVisualData>();

    if (!executionState) {
      // No execution state - all nodes idle
      nodes.forEach((node) => {
        data.set(node.id, {
          executionStatus: 'idle',
        });
      });
      return data;
    }

    nodes.forEach((node) => {
      const status = executionState.nodeStates.get(node.id) || 'idle';
      const outputs = executionState.nodeOutputs.get(node.id);
      const isCurrentlyExecuting = executionState.currentNodeId === node.id;
      const taken = takenBranches.get(node.id);
      const takenIsShown = status === 'success' && taken && isStillTaken(node, taken);

      data.set(node.id, {
        executionStatus: status,
        outputs,
        outputLabels: outputs && labelsOfOutputs.current.get(outputs),
        isCurrentlyExecuting,
        // Node states are paced and branch events are not: hold the mark until the node shows success
        takenBranch: takenIsShown ? taken.port : undefined,
      });
    });

    return data;
  }, [nodes, executionState, takenBranches]);

  const executionProgress = useMemo(() => {
    return executionState?.executionProgress || { current: 0, total: 0 };
  }, [executionState]);

  const isExecuting = executionState?.isExecuting || false;

  return {
    edgeStates,
    nodeVisualData,
    executionProgress,
    isExecuting,
    reset, // Export reset for manual control
  };
}
