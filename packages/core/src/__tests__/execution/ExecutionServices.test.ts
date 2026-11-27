import { ExecutionStatus } from '@crystalflow/types';
import { Executor } from '../../execution/Executor';
import { ExecutionContext } from '../../execution/ExecutionContext';
import { Workflow } from '../../workflow/Workflow';
import { Node } from '../../node/Node';
import { defineNode, Output } from '../../node/decorators';

let seenService: unknown = 'not-run';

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
    this.found = seenService !== undefined;
  }

  readService(name: string): unknown {
    return this.getService(name);
  }
}

describe('Execution services', () => {
  beforeEach(() => {
    seenService = 'not-run';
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
