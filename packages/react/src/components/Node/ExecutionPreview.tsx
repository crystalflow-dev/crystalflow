import type { PortDefinition } from '@crystalflow/types';
import { previewValue } from '../../utils/previewValue';

interface ExecutionPreviewProps {
  outputs?: Record<string, unknown>;
  /** The labels of the run, for the ports whose meaning may have changed since */
  labels?: Record<string, string>;
  /** The output ports of the node, which name the other values */
  ports?: Record<string, PortDefinition>;
}

/**
 * The outputs a node produced in the last run, shown inside the node
 */
export const ExecutionPreview = ({ outputs, labels, ports }: ExecutionPreviewProps) => {
  if (!outputs || Object.keys(outputs).length === 0) return null;
  // A Switch case that the app renamed on the canvas shows the engine's label: only that is sure
  const nameOf = (key: string) => labels?.[key] || ports?.[key]?.label || key;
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
          <span
            title={nameOf(key)}
            style={{
              opacity: 0.7,
              // a long label is cut to leave the value room, and a long value never shrinks the label
              flexShrink: 0,
              maxWidth: '120px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {nameOf(key)}:
          </span>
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
