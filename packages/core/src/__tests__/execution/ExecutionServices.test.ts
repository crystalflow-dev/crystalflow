import { ExecutionStatus } from '@crystalflow/types';
import { Executor } from '../../execution/Executor';
import { ExecutionContext } from '../../execution/ExecutionContext';
import { Workflow } from '../../workflow/Workflow';
import { Node } from '../../node/Node';
import { defineNode, Output } from '../../node/decorators';

let seenService: unknown = 'not-run';
let seenOther: unknown = 'not-run';

@defineNode({
  type: 'test.service-reader',
  label: 'Service Reader',
  category: 'Test',
})
class ServiceReaderNode extends Node {
  @Output({ type: 'boolean', label: 'Found' })
  found: boolean = false;

  execute(): void {
    seenService = this.getService('svc');
    seenOther = this.getService('other');
    this.found = seenService !== undefined;
  }

  readService(name: string): unknown {
    return this.getService(name);
  }
}

describe('Execution services', () => {
  beforeEach(() => {
    seenService = 'not-run';
    seenOther = 'not-run';
  });

  function readerWorkflow(): Workflow {
    const workflow = new Workflow('wf-registry', 'Registry');
    workflow.addNode('test.service-reader', { id: 'reader' });
    return workflow;
  }

  describe('Executor service registry', () => {
    it('makes a registered service available to nodes without per-run options', async () => {
      const executor = new Executor();
      const svc = { name: 'registered' };
      executor.registerService('svc', svc);

      const result = await executor.execute(readerWorkflow());

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(seenService).toBe(svc);
    });

    it('lets a per-run service override a registered one for that run only', async () => {
      const executor = new Executor();
      const registered = { name: 'registered' };
      const perRun = { name: 'per-run' };
      executor.registerService('svc', registered);

      await executor.execute(readerWorkflow(), { services: { svc: perRun } });
      expect(seenService).toBe(perRun);

      await executor.execute(readerWorkflow());
      expect(seenService).toBe(registered);
    });

    it('merges per-run services with registered services under other names', async () => {
      const executor = new Executor();
      const registered = { name: 'registered' };
      const other = { name: 'other' };
      executor.registerService('svc', registered);

      await executor.execute(readerWorkflow(), { services: { other } });

      expect(seenService).toBe(registered);
      expect(seenOther).toBe(other);
    });

    it('replaces a service when the same name is registered again', async () => {
      const executor = new Executor();
      const second = { name: 'second' };
      executor.registerService('svc', { name: 'first' });
      executor.registerService('svc', second);

      await executor.execute(readerWorkflow());

      expect(seenService).toBe(second);
    });

    it('reports registration through hasService()', () => {
      const executor = new Executor();

      expect(executor.hasService('svc')).toBe(false);
      executor.registerService('svc', {});
      expect(executor.hasService('svc')).toBe(true);
    });

    it('removes a service with unregisterService()', async () => {
      const executor = new Executor();
      executor.registerService('svc', {});

      expect(executor.unregisterService('svc')).toBe(true);
      expect(executor.hasService('svc')).toBe(false);

      await executor.execute(readerWorkflow());
      expect(seenService).toBeUndefined();
    });

    it('returns false when unregistering a name that was never registered', () => {
      expect(new Executor().unregisterService('missing')).toBe(false);
    });

    it('keeps registries separate between executors', async () => {
      const first = new Executor();
      const second = new Executor();
      first.registerService('svc', { name: 'first' });

      await second.execute(readerWorkflow());

      expect(seenService).toBeUndefined();
      expect(second.hasService('svc')).toBe(false);
    });
  });

  describe('ExecutionContext', () => {
    it('returns the same service reference that was passed in', () => {
      const llm = { complete: jest.fn() };
      const context = new ExecutionContext('exec-1', 'wf-1', {}, { llm });

      expect(context.getService('llm')).toBe(llm);
      expect(context.hasService('llm')).toBe(true);
    });

    it('returns undefined and hasService false when no services are given', () => {
      const context = new ExecutionContext('exec-1', 'wf-1');

      expect(context.getService('llm')).toBeUndefined();
      expect(context.hasService('llm')).toBe(false);
    });

    it('keeps services out of getVariables()', () => {
      const context = new ExecutionContext('exec-1', 'wf-1', { a: 1 }, { llm: {} });

      expect(context.getVariables()).toEqual({ a: 1 });
    });

    it('keeps services out of toJSON()', () => {
      const context = new ExecutionContext('exec-1', 'wf-1', {}, { llm: { secret: 'sk-test' } });

      expect(JSON.stringify(context.toJSON())).not.toContain('sk-test');
    });
  });

  describe('Executor', () => {
    it('exposes services passed to execute() to nodes via getService()', async () => {
      const svc = { name: 'svc' };
      const workflow = new Workflow('wf-services', 'Services');
      workflow.addNode('test.service-reader', { id: 'reader' });

      const result = await new Executor().execute(workflow, { services: { svc } });

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(seenService).toBe(svc);
    });

    it('gives nodes undefined when execute() is called without services', async () => {
      const workflow = new Workflow('wf-no-services', 'No services');
      workflow.addNode('test.service-reader', { id: 'reader' });

      const result = await new Executor().execute(workflow);

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(seenService).toBeUndefined();
    });

    it('does not serialise services into workflow.toJSON() after a run', async () => {
      const workflow = new Workflow('wf-json', 'JSON');
      workflow.addNode('test.service-reader', { id: 'reader' });

      await new Executor().execute(workflow, { services: { svc: { apiKey: 'sk-test' } } });

      expect(JSON.stringify(workflow.toJSON())).not.toContain('sk-test');
    });
  });

  describe('Node', () => {
    it('returns undefined from getService() when no context is attached', () => {
      const node = new ServiceReaderNode('lonely');

      expect(node.readService('svc')).toBeUndefined();
    });
  });
});
