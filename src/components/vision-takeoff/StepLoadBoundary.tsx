'use client';

import { lazy, Suspense, useState, type ComponentType } from 'react';
import Link from 'next/link';

export function focusStepHeading(container: HTMLElement | null) {
  const heading = container?.querySelector('h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

interface StepNoticeProps {
  label: string;
  backLabel: string;
  onBack: () => void;
  retry?: () => void;
}

function StepNotice({ label, backLabel, onBack, retry }: StepNoticeProps) {
  return (
    <section ref={focusStepHeading} className="step-notice">
      <div role={retry ? 'alert' : 'status'}>
        <h1>{retry ? `Couldn’t load ${label}` : `Loading ${label}…`}</h1>
        {retry && <p>Check your connection. You can retry without uploading or scanning your plan again.</p>}
      </div>
      <div className="actions">
        {retry && <button type="button" className="btn btn-primary" onClick={retry}>Try again</button>}
        <button type="button" className="btn btn-secondary" onClick={onBack}>{backLabel}</button>
        {retry && <Link href="/boq/new?method=manual" prefetch={false}>Use manual builder</Link>}
      </div>
      <style jsx>{`
        .step-notice {
          min-height: 50vh;
          padding: 24px;
          background: var(--color-surface);
          border: 1px solid var(--color-border-light);
          border-radius: var(--radius-lg);
          color: var(--color-text);
        }
        h1 { font-size: 1.25rem; }
        p { margin-top: 8px; }
        .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 20px; }
        button, .actions :global(a) { min-height: 44px; }
        button:focus-visible, .actions :global(a:focus-visible) { outline: 3px solid var(--color-focus-ring); outline-offset: 2px; }
        .btn-primary { background: #1d4ed8; }
        .actions :global(a) { display: inline-flex; align-items: center; text-decoration: underline; }
      `}</style>
    </section>
  );
}

/** A lazy type caches its first promise, including a failed download. Give each
 * retry a fresh type, leaving the wizard and its pending save mounted. */
export function deferStep<P extends { onBack: () => void }>(
  label: string,
  backLabel: string,
  load: () => Promise<{ default: ComponentType<P> }>,
) {
  function createAttempt() {
    return lazy(async () => {
      // Only handle import failures here. Rendering and saving have their own errors.
      const loaded = await load().catch(() => null);
      function Attempt({ stepProps, retry }: { stepProps: P; retry: () => void }) {
        if (!loaded) {
          return <StepNotice label={label} backLabel={backLabel} onBack={stepProps.onBack} retry={retry} />;
        }
        const Step = loaded.default;
        return <div ref={focusStepHeading}><Step {...stepProps} /></div>;
      }
      return { default: Attempt };
    });
  }

  return function StepLoadBoundary(props: P) {
    const [Attempt, setAttempt] = useState(createAttempt);
    return (
      <Suspense fallback={<StepNotice label={label} backLabel={backLabel} onBack={props.onBack} />}>
        <Attempt stepProps={props} retry={() => setAttempt(createAttempt())} />
      </Suspense>
    );
  };
}
