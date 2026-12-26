import { Workflow } from '../workflow/Workflow';
import { Node } from '../node/Node';
import { ExecutionContext } from './ExecutionContext';
import {
  ExecutionError,
  NodeExecutionError,
  ValidationError,
  TimeoutError,
  CancellationError,
  UserCancelledError,
} from './errors';
import {
  ExecutionOptions,
  ExecutionResult,
  ExecutionStatus,
  NodeExecutionResult,
  NodeState,
  ExecutionId,
  CancellationReason,
  ExecutionState,
  ConnectionExecutionState,
  ExecutionStepType,
} from '@crystalflow/types';
import { AsyncEventEmitter } from '../utils/AsyncEventEmitter';
import { ExecutionPlan } from './ExecutionPlan';
import { ExecutionPlanBuilder } from './ExecutionPlanBuilder';
import { PlanExecutor } from './PlanExecutor';
import { ExecutionStateTracker } from './ExecutionStateTracker';
import { delivers, runRecord, skippedByRun } from './runRecord';

/**
 * Executor events
 * All event listeners can be synchronous or asynchronous.
 * The executor will wait for all listeners to complete before continuing.
 */
export interface ExecutorEvents {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: (...args: any[]) => void | Promise<void>;
  beforeExecute: (context: ExecutionContext) => void | Promise<void>;
  afterExecute: (result: ExecutionResult) => void | Promise<void>;
  onPlanBuilt: (plan: ExecutionPlan) => void | Promise<void>;
  onStepStart: (stepId: string, stepType: string) => void | Promise<void>;
  onStepComplete: (stepId: string, stepType: string) => void | Promise<void>;
  onStepError: (stepId: string, stepType: string, error: Error) => void | Promise<void>;
  onNodeStart: (nodeId: string, node: Node) => void | Promise<void>;
  onNodeComplete: (nodeId: string, result: NodeExecutionResult) => void | Promise<void>;
  onNodeError: (nodeId: string, error: Error) => void | Promise<void>;
  onError: (error: Error) => void | Promise<void>;
  onCancellation: (
    executionId: string,
    reason: CancellationReason,
    cancelledAt: Date
  ) => void | Promise<void>;
  onBranchEnter: (nodeId: string, branchId: string, condition: string) => void | Promise<void>;
  onBranchExit: (nodeId: string, branchId: string) => void | Promise<void>;
  onStateChange: (state: ExecutionState) => void | Promise<void>;
  onConnectionActive: (connection: ConnectionExecutionState) => void | Promise<void>;
  onConnectionComplete: (connection: ConnectionExecutionState) => void | Promise<void>;
}

/**
 * Executor orchestrates the execution of workflows.
 * It manages execution flow, data transfer, timing, and event emission.
 *
 * All event listeners (both sync and async) will be awaited before continuing execution.
 *
 * @example
 * ```typescript
 * const executor = new Executor();
 *
 * // Listen to events (can be async!)
 * executor.on('onNodeStart', async (nodeId) => {
 *   await logToDatabase(nodeId);
 *   console.log(`Node ${nodeId} started`);
 * });
 *
 * // Execute workflow
 * const result = await executor.execute(workflow, {
 *   timeout: 30000,
 *   variables: { apiKey: 'xxx' }
 * });
 * ```
 */
export class Executor extends AsyncEventEmitter<ExecutorEvents> {
  private _activeExecutions: Map<ExecutionId, ExecutionContext> = new Map();
  private _planBuilder: ExecutionPlanBuilder = new ExecutionPlanBuilder();
  private _planExecutor: PlanExecutor = new PlanExecutor();
  private _stateTracker: ExecutionStateTracker | null = null;

  /**
   * Execute a workflow
   * @param workflow - The workflow to execute
   * @param options - Execution options
   * @returns Execution result with status, timing, and node results
   */
  async execute(workflow: Workflow, options: ExecutionOptions = {}): Promise<ExecutionResult> {
    // Generate execution ID
    const executionId = this.generateExecutionId();

    // Create execution context
    const context = new ExecutionContext(executionId, workflow.id, options.variables);

    // Track active execution
    this._activeExecutions.set(executionId, context);

    let timeoutHandle: NodeJS.Timeout | undefined;
    let abortListener: (() => void) | undefined;
    let stateTracker: ExecutionStateTracker | undefined;

    try {
      // Validate workflow
      const validation = workflow.validate();
      if (!validation.valid) {
        const errorMessages = validation.errors.map((e) => e.message);
        throw new ValidationError('Workflow validation failed', {
          validationErrors: errorMessages,
          executionId,
          workflowId: workflow.id,
        });
      }

      // Set up external abort signal listener if provided
      if (options.abortSignal) {
        // Check if already aborted
        if (options.abortSignal.aborted) {
          throw new CancellationError('Execution aborted before start', {
            reason: CancellationReason.ExternalSignal,
            executionId,
            workflowId: workflow.id,
          });
        }

        // Listen for abort event
        abortListener = () => {
          context.cancel(CancellationReason.ExternalSignal);
        };
        options.abortSignal.addEventListener('abort', abortListener);
      }

      // Set up timeout if specified
      if (options.timeout && options.timeout > 0) {
        timeoutHandle = setTimeout(() => {
          context.cancel(CancellationReason.Timeout);
        }, options.timeout);
      }

      // Update status and emit event
      context.status = ExecutionStatus.Running;
      await this.emitAsync('beforeExecute', context);

      // Build execution plan
      const executionPlan = this._planBuilder.build(workflow);
      context.executionPlan = executionPlan;
      await this.emitAsync('onPlanBuilt', executionPlan);

      // Initialize state tracker
      stateTracker = new ExecutionStateTracker(executionId, workflow.id);
      this._stateTracker = stateTracker;

      // Extract node execution order from plan
      const executionOrder = this.extractExecutionOrder(executionPlan);
      this._stateTracker.startExecution(executionOrder);

      // Emit initial state
      await this.emitAsync('onStateChange', this._stateTracker.getState());

      // Execute the plan
      await this._planExecutor.execute(executionPlan, workflow, context, this);

      // Mark as successful
      context.complete(ExecutionStatus.Success);

      // Build and return result
      const result = this.buildExecutionResult(context);
      await this.emitAsync('afterExecute', result);

      return result;
    } catch (error) {
      // Handle cancellation errors specially
      if (
        error instanceof CancellationError ||
        error instanceof TimeoutError ||
        error instanceof UserCancelledError
      ) {
        // Mark as cancelled (already set by cancel() but ensure it)
        context.complete(ExecutionStatus.Cancelled);

        // Emit cancellation event
        const reason = context.cancellationReason || CancellationReason.Timeout;
        const cancelledAt = context.cancelledAt || new Date();
        await this.emitAsync('onCancellation', executionId, reason, cancelledAt);

        const result = this.buildExecutionResult(context, error as ExecutionError);
        await this.emitAsync('afterExecute', result);

        return result;
      }

      // Handle other execution errors
      const executionError =
        error instanceof ExecutionError
          ? error
          : new ExecutionError(String(error), {
              executionId,
              workflowId: workflow.id,
              cause: error as Error,
            });

      context.complete(ExecutionStatus.Failed);

      await this.emitAsync('onError', executionError);

      const result = this.buildExecutionResult(context, executionError);
      await this.emitAsync('afterExecute', result);

      return result;
    } finally {
      // Clear timeout
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }

      // Remove abort signal listener
      if (abortListener && options.abortSignal) {
        options.abortSignal.removeEventListener('abort', abortListener);
      }

      // Complete state tracking, on the tracker of this run: another run may have replaced it since
      if (stateTracker) {
        this.markSkipped(stateTracker, workflow, context);
        stateTracker.completeExecution();
        await this.emitAsync('onStateChange', stateTracker.getState());
        if (this._stateTracker === stateTracker) this._stateTracker = null;
      }

      // Remove from active executions
      this._activeExecutions.delete(executionId);
    }
  }

  /**
   * Mark what the run skipped. Only at its end is it known what no branch led to.
   */
  private markSkipped(
    stateTracker: ExecutionStateTracker,
    workflow: Workflow,
    context: ExecutionContext
  ): void {
    const { nodeIds, connections } = skippedByRun(workflow, runRecord(context));
    nodeIds.forEach((nodeId) => stateTracker.setNodeState(nodeId, 'skipped'));
    connections.forEach(({ sourceNodeId, sourcePort, targetNodeId, targetPort }) =>
      stateTracker.setConnectionSkipped(
        `${sourceNodeId}-${sourcePort}-${targetNodeId}-${targetPort}`,
        sourceNodeId,
        sourcePort,
        targetNodeId,
        targetPort
      )
    );
  }

  /**
   * Execute a single node
   */
  public async executeNode(
    node: Node,
    workflow: Workflow,
    context: ExecutionContext
  ): Promise<void> {
    const startTime = new Date();
    // Capture a local reference to avoid concurrent mutation from other executions
    // setting this._stateTracker to null in their finally blocks
    const stateTracker = this._stateTracker;
    runRecord(context).ran.add(node.id);

    try {
      // Update state tracker - node queued then running
      if (stateTracker) {
        // First set to queued (node is about to execute)
        stateTracker.setNodeState(node.id, 'queued');
        await this.emitAsync('onStateChange', stateTracker.getState());

        // Then set to running
        stateTracker.setNodeState(node.id, 'running');
        await this.emitAsync('onStateChange', stateTracker.getState());
      }

      // Emit node start event
      await this.emitAsync('onNodeStart', node.id, node);

      // Transfer data from connected nodes (and track connections)
      await this.transferNodeDataWithTracking(node.id, workflow, context);

      // Inject execution context into node for cancellation support
      node._executionContext = context;

      // Execute the node (calls validate + execute + state management)
      await node.run();

      // Record execution result
      const endTime = new Date();

      const result: NodeExecutionResult = {
        nodeId: node.id,
        state: node.state,
        outputs: this.extractNodeOutputs(node),
        startTime,
        endTime,
        duration: endTime.getTime() - startTime.getTime(),
      };

      context.setNodeResult(node.id, result);

      // Update state tracker - node completed successfully
      if (stateTracker) {
        stateTracker.setNodeState(node.id, 'success');
        stateTracker.setNodeOutput(node.id, result.outputs);
        await this.emitAsync('onStateChange', stateTracker.getState());
      }

      // Emit node complete event
      await this.emitAsync('onNodeComplete', node.id, result);
    } catch (error) {
      // If it's a cancellation error, let it propagate immediately
      if (
        error instanceof CancellationError ||
        error instanceof TimeoutError ||
        error instanceof UserCancelledError
      ) {
        throw error;
      }

      // Record error result for non-cancellation errors
      const nodeError = new NodeExecutionError(
        `Node execution failed: ${error instanceof Error ? error.message : String(error)}`,
        {
          nodeId: node.id,
          nodeType: node.type,
          executionId: context.executionId,
          workflowId: context.workflowId,
          cause: error instanceof Error ? error : undefined,
        }
      );

      const result: NodeExecutionResult = {
        nodeId: node.id,
        state: NodeState.Error,
        outputs: {},
        error: nodeError,
        startTime,
        endTime: new Date(),
        duration: Date.now() - startTime.getTime(),
      };

      context.setNodeResult(node.id, result);

      // Update state tracker - node failed
      if (stateTracker) {
        stateTracker.setNodeState(node.id, 'error');
        await this.emitAsync('onStateChange', stateTracker.getState());
      }

      // Emit node error event
      await this.emitAsync('onNodeError', node.id, nodeError);

      // Re-throw to stop execution
      throw nodeError;
    } finally {
      // Clear execution context from node
      node._executionContext = undefined;
    }
  }

  /**
   * Transfer data from connected nodes to the target node
   * Legacy method - use transferNodeDataWithTracking for state tracking
   */
  private transferNodeData(targetNodeId: string, workflow: Workflow): void {
    for (const connection of workflow.connections.values()) {
      if (connection.targetNodeId === targetNodeId) {
        const sourceNode = workflow.nodes.get(connection.sourceNodeId);
        const targetNode = workflow.nodes.get(connection.targetNodeId);

        if (sourceNode && targetNode) {
          connection.transferData(sourceNode, targetNode);
        }
      }
    }
  }

  /**
   * Transfer data from connected nodes with state tracking
   */
  private async transferNodeDataWithTracking(
    targetNodeId: string,
    workflow: Workflow,
    context: ExecutionContext
  ): Promise<void> {
    // Capture a local reference to avoid concurrent mutation from other executions
    const currentTracker = this._stateTracker;
    const record = runRecord(context);

    for (const connection of workflow.connections.values()) {
      if (connection.targetNodeId === targetNodeId) {
        const sourceNode = workflow.nodes.get(connection.sourceNodeId);
        const targetNode = workflow.nodes.get(connection.targetNodeId);

        if (sourceNode && targetNode) {
          // Get the data being transferred
          const sourceValue = sourceNode.getOutput(connection.sourcePort);

          // Report only what this run brings, not a branch it did not take
          const isDelivery = delivers(record, connection, sourceValue);
          const stateTracker = isDelivery ? currentTracker : null;
          if (isDelivery) record.delivered.add(connection.id);

          // Track connection activation
          if (stateTracker) {
            const connectionId = `${connection.sourceNodeId}-${connection.sourcePort}-${connection.targetNodeId}-${connection.targetPort}`;

            stateTracker.setConnectionActive(
              connectionId,
              connection.sourceNodeId,
              connection.sourcePort,
              connection.targetNodeId,
              connection.targetPort,
              sourceValue
            );

            // Emit connection active event
            const connectionState = stateTracker.getConnectionState(connectionId);
            if (connectionState) {
              await this.emitAsync('onConnectionActive', connectionState);
            }
          }

          // Transfer the data
          connection.transferData(sourceNode, targetNode);

          // Mark connection as completed
          if (stateTracker) {
            const connectionId = `${connection.sourceNodeId}-${connection.sourcePort}-${connection.targetNodeId}-${connection.targetPort}`;
            stateTracker.setConnectionCompleted(connectionId);

            // Emit connection complete event
            const connectionState = stateTracker.getConnectionState(connectionId);
            if (connectionState) {
              await this.emitAsync('onConnectionComplete', connectionState);
            }
          }
        }
      }
    }
  }

  /**
   * Extract output values from a node
   */
  private extractNodeOutputs(node: Node): Record<string, unknown> {
    const outputs: Record<string, unknown> = {};
    const outputPorts = node.getOutputs();

    for (const output of outputPorts) {
      const value = node.getOutput(output.id);
      if (value !== undefined) {
        outputs[output.id] = value;
      }
    }

    return outputs;
  }

  /**
   * Build execution result
   */
  private buildExecutionResult(context: ExecutionContext, error?: Error): ExecutionResult {
    return {
      id: context.executionId,
      workflowId: context.workflowId,
      status: context.status,
      startTime: context.startTime,
      endTime: context.endTime,
      duration: context.duration,
      nodeResults: context.getNodeResults(),
      error,
      cancellationReason: context.cancellationReason,
      cancelledAt: context.cancelledAt,
    };
  }

  /**
   * Generate a unique execution ID
   */
  private generateExecutionId(): string {
    return `exec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Cancel a specific execution by ID
   * @param executionId - The ID of the execution to cancel
   * @param reason - The reason for cancellation (defaults to UserCancelled)
   * @returns true if execution was found and cancelled, false otherwise
   */
  cancel(
    executionId: ExecutionId,
    reason: CancellationReason = CancellationReason.UserCancelled
  ): boolean {
    const context = this._activeExecutions.get(executionId);
    if (context) {
      context.cancel(reason);
      return true;
    }
    return false;
  }

  /**
   * Cancel all active executions
   * @param reason - The reason for cancellation (defaults to UserCancelled)
   * @returns Number of executions that were cancelled
   */
  cancelAll(reason: CancellationReason = CancellationReason.UserCancelled): number {
    let count = 0;
    for (const context of this._activeExecutions.values()) {
      context.cancel(reason);
      count++;
    }
    return count;
  }

  /**
   * Check if an execution is currently active
   * @param executionId - The ID of the execution to check
   * @returns true if the execution is active, false otherwise
   */
  isExecutionActive(executionId: ExecutionId): boolean {
    return this._activeExecutions.has(executionId);
  }

  /**
   * Get the number of active executions
   * @returns Number of currently running executions
   */
  getActiveExecutionCount(): number {
    return this._activeExecutions.size;
  }

  /**
   * Get current execution state
   * Returns null if no execution is currently active
   * @returns Current execution state or null
   */
  getExecutionState(): ExecutionState | null {
    return this._stateTracker ? this._stateTracker.getState() : null;
  }

  /**
   * Extract node execution order from execution plan
   * Gets all node IDs in the order they appear in the plan
   * @param plan - Execution plan
   * @returns Array of node IDs in execution order
   */
  private extractExecutionOrder(plan: ExecutionPlan): string[] {
    const nodeIds: string[] = [];
    const allSteps = plan.flatten();

    for (const step of allSteps) {
      if (step.type === ExecutionStepType.NodeExecution) {
        nodeIds.push(step.nodeId);
      }
    }

    return nodeIds;
  }
}
