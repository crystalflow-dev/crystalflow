import type { NodeId } from '@crystalflow/types';
import type { Workflow } from '../workflow/Workflow';
import type { Connection } from '../workflow/Connection';
import type { ExecutionContext } from './ExecutionContext';

/** What one run did */
export interface RunRecord {
  /** The nodes that ran, with or without success */
  ran: Set<NodeId>;
  /** The output port each control flow node took */
  taken: Map<NodeId, string>;
  /** The IDs of the connections that delivered */
  delivered: Set<string>;
}

// By context, because one executor can have several runs at once
const records = new WeakMap<ExecutionContext, RunRecord>();

/** The record of a run, started on first use */
export function runRecord(context: ExecutionContext): RunRecord {
  const record = records.get(context) ?? {
    ran: new Set(),
    taken: new Map(),
    delivered: new Set(),
  };
  records.set(context, record);
  return record;
}

const leavesPortNotTaken = ({ taken }: RunRecord, connection: Connection): boolean => {
  const port = taken.get(connection.sourceNodeId);
  return port !== undefined && port !== connection.sourcePort;
};

/**
 * Whether a connection brings its target something from this run.
 *
 * A control flow node can set an output besides the one it takes, such as a score beside valid and
 * invalid: the run does not leave by it, but its value does reach a node that runs.
 */
export function delivers(record: RunRecord, connection: Connection, value: unknown): boolean {
  return (
    record.ran.has(connection.sourceNodeId) &&
    (!leavesPortNotTaken(record, connection) || value !== undefined)
  );
}

/**
 * The nodes and connections a finished run skipped.
 *
 * A node is skipped when a port not taken leads to it and nothing else does. One that another way
 * leads to is not, even if it did not run: the run failed first, or the plan left it out.
 */
export function skippedByRun(
  workflow: Workflow,
  record: RunRecord
): { nodeIds: Set<NodeId>; connections: Connection[] } {
  const connections = [...workflow.connections.values()];
  const notTaken = connections.filter((each) => leavesPortNotTaken(record, each));
  const targets = new Set(connections.map((each) => each.targetNodeId));
  const entries = [...workflow.nodes.keys()].filter((id) => !targets.has(id));

  const live = reach(
    entries,
    connections.filter((each) => !leavesPortNotTaken(record, each))
  );
  const nodeIds = new Set(
    [
      ...reach(
        notTaken.map((each) => each.targetNodeId),
        connections
      ),
    ].filter((id) => !live.has(id) && !record.ran.has(id))
  );

  return {
    nodeIds,
    connections: connections.filter(
      (each) =>
        !record.delivered.has(each.id) &&
        (leavesPortNotTaken(record, each) ||
          nodeIds.has(each.sourceNodeId) ||
          nodeIds.has(each.targetNodeId))
    ),
  };
}

/** The given nodes, and every node the connections lead to from them */
function reach(from: NodeId[], connections: Connection[]): Set<NodeId> {
  const next = new Map<NodeId, NodeId[]>();
  for (const { sourceNodeId, targetNodeId } of connections) {
    next.set(sourceNodeId, [...(next.get(sourceNodeId) ?? []), targetNodeId]);
  }
  // A Set also visits what is added to it on the way
  const reached = new Set(from);
  for (const nodeId of reached) next.get(nodeId)?.forEach((id) => reached.add(id));
  return reached;
}
