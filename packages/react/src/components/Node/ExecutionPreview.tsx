import { previewValue } from '../../utils/previewValue';

/**
 * The outputs a node produced in the last run, shown inside the node
 */
export const ExecutionPreview = ({ outputs }: { outputs?: Record<string, unknown> }) => {
  if (!outputs || Object.keys(outputs).length === 0) return null;
  return (
    <div
      className="node-execution-preview"
      style={{
        marginTop: 'var(--space-2)',
        padding: 'var(--space-2)',
        // a long value wraps here; without a width of its own the preview would stretch the node
        maxWidth: '240px',
        background: 'var(--color-bg-tertiary)',
        borderRadius: 'var(--radius-sm)',
        fontSize: 'var(--font-size-xs)',
        color: 'var(--color-text-secondary)',
      }}
    >
      <div style={{ fontWeight: 'var(--font-weight-semibold)', marginBottom: 'var(--space-1)' }}>
        Output Preview:
      </div>
      {Object.entries(outputs).map(([key, value]) => (
        <div
          key={key}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
          }}
        >
          <span style={{ opacity: 0.7 }}>{key}:</span>
          <span
            style={{
              fontFamily: 'var(--font-family-mono)',
              fontWeight: 'var(--font-weight-medium)',
              textAlign: 'right',
              overflowWrap: 'anywhere',
            }}
          >
            {previewValue(value)}
          </span>
        </div>
      ))}
    </div>
  );
};
