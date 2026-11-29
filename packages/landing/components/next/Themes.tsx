'use client';

import 'reflect-metadata';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import type { WorkflowBuilder as Builder } from '@crystalflow/react';
import Code from '@/components/next/Code';
import { demoNodes } from '@/lib/demoNodes';
import { demoWorkflow } from '@/lib/demoWorkflow';
import { looks } from '@/lib/looks';
import type { Look } from '@/lib/looks';

type LookBuilderProps = Omit<ComponentProps<typeof Builder>, 'theme'> & { look: Look };

/**
 * The builder in one look. A look with colours of its own becomes a theme through the library's
 * createTheme, which loads with the builder so the page does not carry the library before it is needed.
 */
const LookBuilder = dynamic(
  () =>
    import('@crystalflow/react').then((mod) => {
      const themes = new Map<Look['id'], ReturnType<typeof mod.createTheme>>();
      const themeOf = (look: Look) => {
        if (!look.colors) return look.theme;
        if (!themes.has(look.id)) themes.set(look.id, mod.createTheme(look.theme, look.colors));
        return themes.get(look.id);
      };
      return function InLook({ look, ...props }: LookBuilderProps) {
        return <mod.WorkflowBuilder {...props} theme={themeOf(look)} />;
      };
    }),
  { ssr: false }
);

type Ports = Record<string, { label?: string }>;
type NodeView = {
  label?: string;
  category?: string;
  color?: string;
  inputs?: Ports;
  outputs?: Ports;
  executionStatus?: string;
};

const portNames = (ports?: Ports) => Object.keys(ports ?? {});

/**
 * The page's own node, in place of the built-in header and body: a dark card with the node's
 * colour as a badge, its category above its name, and the ports it reads and writes.
 */
function MyNode(data: NodeView) {
  const reads = portNames(data.inputs);
  const writes = portNames(data.outputs);
  return (
    <div
      className="cf-look"
      data-status={data.executionStatus}
      style={{ '--look': data.color } as React.CSSProperties}
    >
      <span className="cf-look__badge" aria-hidden="true">
        {data.label?.charAt(0)}
      </span>
      <span className="cf-look__category">{data.category}</span>
      <span className="cf-look__label">{data.label}</span>
      <span className="cf-look__ports">
        <span>{reads.length ? reads.join(', ') : 'start'}</span>
        <span aria-hidden="true">→</span>
        <span>{writes.length ? writes.join(', ') : 'end'}</span>
      </span>
    </div>
  );
}

export default function Themes() {
  const [chosen, setChosen] = useState(1);
  // stacked under the heading, the window has room for the canvas only
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const read = () => setCompact(media.matches);
    read();
    media.addEventListener('change', read);
    return () => media.removeEventListener('change', read);
  }, []);
  const look = looks[chosen];

  return (
    <section className="section" id="themes" aria-labelledby="themes-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="themes-h">
            The editor takes your look. <span className="muted">Each change is one prop.</span>
          </h2>
          <p>
            Light and dark themes are built in. A render prop replaces the body of every node with a
            component of your own, and a theme of your own recolours the rest.
          </p>
        </div>
        <div className="fill">
          <div className="ui cf-win cf-themes">
            <div className="cf-win__bar">
              <span className="cf-win__file">
                <Code code={look.code} lang="ts" />
              </span>
              <div className="cf-demo__tabs" role="group" aria-label="Look of the editor">
                {looks.map((option, i) => (
                  <button
                    key={option.id}
                    type="button"
                    className="cf-win__btn"
                    aria-pressed={chosen === i}
                    onClick={() => setChosen(i)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="cf-themes__builder">
              <LookBuilder
                nodes={demoNodes as never}
                initialWorkflow={demoWorkflow}
                key={look.ownNodes ? 'own' : 'built-in'}
                look={look}
                renderNodeContent={look.ownNodes ? (MyNode as never) : undefined}
                showToolbar={false}
                showJsonEditor={false}
                showProperties={false}
                showPalette={!compact}
                uiSettings={{ minimap: false, controls: !compact }}
                reactFlowCustomization={{
                  reactFlowProps: {
                    fitView: true,
                    fitViewOptions: { padding: 0.25, maxZoom: 1 },
                    zoomOnScroll: false,
                    panOnScroll: false,
                    preventScrolling: false,
                  } as never,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
