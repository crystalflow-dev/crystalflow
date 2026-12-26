import 'reflect-metadata';
import { Workflow } from '../../workflow/Workflow';
import { Node } from '../../node/Node';
import { defineNode, Input, Output } from '../../node/decorators';
import { IfNode } from '../../builtin/flow/IfNode';
import { SwitchNode } from '../../builtin/flow/SwitchNode';
import { Executor } from '../../execution/Executor';
import { UserCancelledError } from '../../execution/errors';
import type { ExecutionState } from '@crystalflow/types';

@defineNode({ type: 'test.step', label: 'Step', category: 'Test' })
class StepNode extends Node {
  @Input({ type: 'any', label: 'A' })
  a?: unknown;

  @Input({ type: 'any', label: 'B' })
  b?: unknown;

  @Output({ type: 'any', label: 'Out' })
  out?: unknown;

  execute(): void {
    this.out = 'done';
  }
}

/** Chooses valid or invalid, and gives a score beside the choice */
@defineNode({ type: 'test.grade', label: 'Grade', category: 'Test' })
class GradeNode extends Node {
  isValid = true;

  @Output({ type: 'any', label: 'Valid' })
  valid?: unknown;

  @Output({ type: 'any', label: 'Invalid' })
  invalid?: unknown;

  @Output({ type: 'any', label: 'Score' })
  score?: unknown;

  execute(): void {
    this.score = 7;
  }

  evaluateCondition(): string {
    return this.isValid ? 'valid' : 'invalid';
  }
}

const branchNode = (id: string, take: 'then' | 'else') => {
  const node = new IfNode(id);
  node.condition = take === 'then';
  return node;
};
const steps = (...ids: string[]) => ids.map((id) => new StepNode(id));

/** Wires are written `source.port>target.port`, and planned in the order the nodes are given */
const build = (nodes: Node[], wires: string[]) => {
  const workflow = new Workflow();
  nodes.forEach((node) => workflow.addNodeInstance(node));
  wires.forEach((wire) => {
    const [source, target] = wire.split('>').map((end) => end.split('.'));
    workflow.connect(source[0], source[1], target[0], target[1]);
  });
  return workflow;
};

const run = async (workflow: Workflow, executor = new Executor()) => {
  const states: ExecutionState[] = [];
  const carried: string[] = [];
  executor.on('onStateChange', (state) => void states.push(state));
  executor.on('onConnectionActive', ({ id }) => void carried.push(id));
  const result = await executor.execute(workflow);
  const last = states[states.length - 1];

  const node = (id: string) => last.nodeStates.get(id) ?? 'idle';
  const wire = (path: string) =>
    last.connectionStates.get(path.replace(/[.>]/g, '-'))?.state ?? 'idle';
  return { result, states, carried, last, node, wire };
};

describe('Nodes and connections of a branch not taken', () => {
  it('are skipped down the whole branch, from the wire that leaves the port', async () => {
    const { result, node, wire, last } = await run(
      build(
        [branchNode('if', 'else'), ...steps('a', 'a2', 'b')],
        ['if.thenOutput>a.a', 'a.out>a2.a', 'if.elseOutput>b.a']
      )
    );

    expect(result.status).toBe('success');
    expect([node('if'), node('b')]).toEqual(['success', 'success']);
    expect([node('a'), node('a2')]).toEqual(['skipped', 'skipped']);
    expect(wire('if.elseOutput>b.a')).toBe('completed');
    expect(wire('if.thenOutput>a.a')).toBe('skipped');
    expect(wire('a.out>a2.a')).toBe('skipped');
    expect(last.executionProgress.current).toBe(2);
  });

  it('are told when the run ends, and not before', async () => {
    const { states } = await run(
      build(
        [branchNode('if', 'else'), ...steps('a', 'b')],
        ['if.thenOutput>a.a', 'if.elseOutput>b.a']
      )
    );

    const told = states.filter(
      ({ nodeStates, connectionStates }) =>
        nodeStates.has('a') || connectionStates.has('if-thenOutput-a-a')
    );
    expect(told).toEqual([states[states.length - 1]]);
    expect(told[0].isExecuting).toBe(false);
  });

  it('are skipped for every case of a Switch but the one it took', async () => {
    const switchNode = new SwitchNode('switch');
    switchNode.cases = ['x', 'y'];
    switchNode.value = 'y';
    const { node } = await run(
      build(
        [switchNode, ...steps('x', 'y', 'other')],
        ['switch.case_0>x.a', 'switch.case_1>y.a', 'switch.default>other.a']
      )
    );

    expect([node('x'), node('y'), node('other')]).toEqual(['skipped', 'success', 'skipped']);
  });

  it('take a nested control flow node along with all its branches', async () => {
    const { node, wire } = await run(
      build(
        [branchNode('if', 'else'), branchNode('inner', 'then'), ...steps('a', 'b')],
        ['if.thenOutput>inner.value', 'inner.thenOutput>a.a', 'inner.elseOutput>b.a']
      )
    );

    expect([node('inner'), node('a'), node('b')]).toEqual(['skipped', 'skipped', 'skipped']);
    expect(wire('inner.thenOutput>a.a')).toBe('skipped');
  });

  it('do not include a node that something outside the branch leads to as well', async () => {
    const { node, wire } = await run(
      build(
        [...steps('template'), branchNode('if', 'else'), ...steps('email')],
        ['template.out>email.b', 'if.thenOutput>email.a']
      )
    );

    expect([node('template'), node('email')]).toEqual(['success', 'idle']);
    expect(wire('template.out>email.b')).toBe('idle');
    expect(wire('if.thenOutput>email.a')).toBe('skipped');
  });

  it('do not include a merge that runs by the other branch, only its wire from the skipped side', async () => {
    const { node, wire, carried } = await run(
      build(
        [branchNode('if', 'else'), ...steps('a', 'b', 'merge')],
        ['if.thenOutput>a.a', 'if.elseOutput>b.a', 'a.out>merge.a', 'b.out>merge.b']
      )
    );

    expect([node('a'), node('b'), node('merge')]).toEqual(['skipped', 'success', 'success']);
    expect(wire('a.out>merge.a')).toBe('skipped');
    expect(wire('b.out>merge.b')).toBe('completed');
    expect(carried).not.toContain('a-out-merge-a');
  });

  it.each([
    ['runs', ['if', 'entry', 'a', 'join'], 'success'],
    // With the entry point first, the plan puts the join in the Then branch
    ['is left out by the plan', ['entry', 'if', 'a', 'join'], 'idle'],
  ])('do not include the join of a second entry point when it %s', async (_, order, state) => {
    const { node } = await run(
      build(
        order.map((id) => (id === 'if' ? branchNode('if', 'else') : new StepNode(id))),
        ['if.thenOutput>a.a', 'a.out>join.a', 'entry.out>join.b']
      )
    );

    expect([node('a'), node('join')]).toEqual(['skipped', state]);
  });

  describe('of two entry points into one node', () => {
    const twoIfs = (second: 'then' | 'else') =>
      build(
        [branchNode('if1', 'else'), branchNode('if2', second), ...steps('m')],
        ['if1.thenOutput>m.a', 'if2.thenOutput>m.b']
      );

    it('do not include the node when the second leads to it', async () => {
      const { states, node, wire } = await run(twoIfs('then'));

      expect(node('m')).toBe('idle');
      expect(wire('if1.thenOutput>m.a')).toBe('skipped');
      expect(wire('if2.thenOutput>m.b')).toBe('idle');
      expect(states.some((state) => state.nodeStates.get('m') === 'skipped')).toBe(false);
    });

    it('include the node when neither leads to it', async () => {
      const { node, wire } = await run(twoIfs('else'));

      expect(node('m')).toBe('skipped');
      expect(wire('if2.thenOutput>m.b')).toBe('skipped');
    });

    it('include the wire of the second alone when the first has the node run', async () => {
      const workflow = twoIfs('else');
      (workflow.nodes.get('if1') as IfNode).condition = true;
      const { node, wire, carried } = await run(workflow);

      expect(node('m')).toBe('success');
      expect(wire('if1.thenOutput>m.a')).toBe('completed');
      // The node ran before the second If, so nothing came along this wire
      expect(wire('if2.thenOutput>m.b')).toBe('skipped');
      expect(carried).toEqual(['if1-thenOutput-m-a']);
    });
  });

  it('do not include a merge the engine leaves out although the branch taken leads to it', async () => {
    // The plan holds a merge in one branch only, so it does not run when the other is taken
    const { node, wire } = await run(
      build(
        [branchNode('if', 'then'), ...steps('a', 'b', 'merge', 'after')],
        [
          'if.thenOutput>a.a',
          'if.elseOutput>b.a',
          'a.out>merge.a',
          'b.out>merge.b',
          'merge.out>after.a',
        ]
      )
    );

    expect([node('a'), node('b')]).toEqual(['success', 'skipped']);
    expect([node('merge'), node('after')]).toEqual(['idle', 'idle']);
    expect([wire('a.out>merge.a'), wire('b.out>merge.b')]).toEqual(['idle', 'skipped']);
  });

  it('include a node whose last way is closed by a later decision', async () => {
    const { node } = await run(
      build(
        [branchNode('if', 'else'), branchNode('inner', 'else'), ...steps('target')],
        ['if.thenOutput>target.a', 'if.elseOutput>inner.value', 'inner.thenOutput>target.b']
      )
    );

    expect([node('inner'), node('target')]).toEqual(['success', 'skipped']);
  });

  it('are worked out again for the next run', async () => {
    const ifNode = branchNode('if', 'else');
    const workflow = build(
      [ifNode, ...steps('a', 'b')],
      ['if.thenOutput>a.a', 'if.elseOutput>b.a']
    );
    const executor = new Executor();
    await run(workflow, executor);

    ifNode.condition = true;
    const { node, wire } = await run(workflow, executor);
    expect([node('a'), node('b')]).toEqual(['success', 'skipped']);
    expect(wire('if.thenOutput>a.a')).toBe('completed');
  });

  it('include the side taken by the last run when a workflow runs again', async () => {
    const ifNode = branchNode('if', 'then');
    ifNode.value = 'data';
    const workflow = build(
      [ifNode, ...steps('a', 'b')],
      ['if.thenOutput>a.a', 'if.elseOutput>b.a']
    );
    await run(workflow);

    ifNode.condition = false;
    const { node, wire } = await run(workflow);
    expect([node('a'), node('b')]).toEqual(['skipped', 'success']);
    expect(wire('if.thenOutput>a.a')).toBe('skipped');
    expect(wire('if.elseOutput>b.a')).toBe('completed');
  });

  it('include that side into a merge, as an If and a Switch clear the outputs they leave', async () => {
    const ifNode = branchNode('if', 'else');
    ifNode.value = 'data';
    const ifWorkflow = build([ifNode, ...steps('m')], ['if.thenOutput>m.a', 'if.elseOutput>m.b']);
    await run(ifWorkflow);
    ifNode.condition = true;
    const afterIf = await run(ifWorkflow);
    expect(afterIf.node('m')).toBe('success');
    expect(afterIf.wire('if.elseOutput>m.b')).toBe('skipped');

    const switchNode = new SwitchNode('switch');
    switchNode.cases = ['x', 'y'];
    switchNode.value = 'y';
    switchNode.data = 'data';
    const switchWorkflow = build(
      [switchNode, ...steps('m')],
      ['switch.case_0>m.a', 'switch.case_1>m.b']
    );
    await run(switchWorkflow);
    switchNode.value = 'x';
    const afterSwitch = await run(switchWorkflow);
    expect(afterSwitch.node('m')).toBe('success');
    expect(afterSwitch.wire('switch.case_1>m.b')).toBe('skipped');
  });

  it('include the wire of a skipped node that still holds the output of an earlier run', async () => {
    const ifNode = branchNode('if', 'then');
    const workflow = build(
      [ifNode, ...steps('a', 'b', 'merge')],
      ['if.thenOutput>a.a', 'if.elseOutput>b.a', 'a.out>merge.a', 'b.out>merge.b']
    );
    await run(workflow);

    ifNode.condition = false;
    const { node, wire, carried } = await run(workflow);
    expect([node('a'), node('merge')]).toEqual(['skipped', 'success']);
    expect(wire('a.out>merge.a')).toBe('skipped');
    expect(carried).not.toContain('a-out-merge-a');
  });

  it('leave alone a run on the same executor that goes the other way', async () => {
    const thenWires = ['if.thenOutput>a.a', 'a.out>a2.a', 'a2.out>a3.a'];
    const elseWires = ['if.elseOutput>b.a', 'b.out>b2.a', 'b2.out>b3.a'];
    const workflow = (take: 'then' | 'else') =>
      build(
        [branchNode('if', take), ...steps('a', 'a2', 'a3', 'b', 'b2', 'b3')],
        [...thenWires, ...elseWires]
      );
    const executor = new Executor();
    const states: ExecutionState[] = [];
    const carried: string[] = [];
    executor.on('onStateChange', (state) => void states.push(state));
    executor.on('onConnectionActive', ({ id }) => void carried.push(id));

    const [first, second] = await Promise.all([
      executor.execute(workflow('else')),
      executor.execute(workflow('then')),
    ]);

    const skippedIn = (id: string) =>
      new Set(
        states
          .filter((state) => state.executionId === id)
          .flatMap((state) => [...state.nodeStates])
          .flatMap(([nodeId, status]) => (status === 'skipped' ? [nodeId] : []))
      );
    expect([...skippedIn(first.id)]).toEqual(['a', 'a2', 'a3']);
    expect([...skippedIn(second.id)]).toEqual(['b', 'b2', 'b3']);
    // Each wire carried data in one of the two runs, whichever run skipped it
    const ids = [...thenWires, ...elseWires].map((wire) => wire.replace(/[.>]/g, '-'));
    expect(carried.sort()).toEqual(ids.sort());
  });

  describe('when the run does not reach its end', () => {
    const workflow = (stop: () => void) => {
      const [b, after] = steps('b', 'after');
      b.execute = stop;
      return build(
        [branchNode('if', 'else'), ...steps('a'), b, after],
        ['if.thenOutput>a.a', 'if.elseOutput>b.a', 'b.out>after.a']
      );
    };

    it('are told after a failure, apart from what the failure kept from running', async () => {
      const { result, node, wire } = await run(
        workflow(() => {
          throw new Error('no');
        })
      );

      expect(result.status).toBe('failed');
      expect([node('a'), node('b'), node('after')]).toEqual(['skipped', 'error', 'idle']);
      expect([wire('if.thenOutput>a.a'), wire('b.out>after.a')]).toEqual(['skipped', 'idle']);
    });

    it('are told after a cancellation', async () => {
      const { result, node } = await run(
        workflow(() => {
          throw new UserCancelledError('stop', { executionId: 'e', workflowId: 'w' });
        })
      );

      expect(result.status).toBe('cancelled');
      expect([node('a'), node('after')]).toEqual(['skipped', 'idle']);
    });

    it('are none when the control flow node could not choose', async () => {
      const ifNode = branchNode('if', 'else');
      ifNode.evaluateCondition = () => {
        throw new Error('no');
      };
      const { result, node, wire } = await run(
        build([ifNode, ...steps('a')], ['if.thenOutput>a.a'])
      );

      expect(result.status).toBe('failed');
      expect([node('a'), wire('if.thenOutput>a.a')]).toEqual(['idle', 'idle']);
    });
  });

  describe('beside an output that carries data without being chosen', () => {
    const grade = () => new GradeNode('grade');
    const wires = ['grade.valid>m.a', 'grade.score>m.b'];

    it('do not include its wire to a node that runs', async () => {
      const { states, node, wire, carried } = await run(build([grade(), ...steps('m')], wires));

      expect(node('m')).toBe('success');
      expect(wire('grade.score>m.b')).toBe('completed');
      expect(carried).toContain('grade-score-m-b');
      const seen = states.map((state) => state.connectionStates.get('grade-score-m-b')?.state);
      expect(seen).not.toContain('skipped');
    });

    it('include a node that only this output leads to, which does not run, and its wire', async () => {
      const { result, node, wire } = await run(
        build([grade(), ...steps('m', 'log')], ['grade.valid>m.a', 'grade.score>log.a'])
      );

      expect(result.nodeResults.has('log')).toBe(false);
      expect(node('log')).toBe('skipped');
      expect(wire('grade.score>log.a')).toBe('skipped');
    });
  });
});
