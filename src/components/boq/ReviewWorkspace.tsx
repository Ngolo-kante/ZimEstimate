'use client';

import { useState, type ReactNode } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import PreConstructionChecklist from '@/app/boq/new/components/PreConstructionChecklist';
import CertificateTracker from '@/app/boq/new/components/CertificateTracker';
import DocumentsTab from '@/components/projects/DocumentsTab';
import Button from '@/components/ui/Button';
import { useBoqWizardStore, type BoqReview } from '@/store/boqWizardStore';
import styles from './ReviewWorkspace.module.css';

interface ReviewWorkspaceProps {
  title: string;
  description: string;
  sourceLabel: string;
  primary: ReactNode;
  /** Save / Share / Download, shown above the BOQ so they are the first thing on the page. */
  actions?: ReactNode;
  planReview?: BoqReview & { locationType: string };
  projectId?: string;
  onSave?: () => void;
  isSaving?: boolean;
}

function Compliance({ review, locationType }: { review: BoqReview; locationType: string }) {
  return (
    <>
      <PreConstructionChecklist
        locationType={locationType}
        preConstructionChecks={review.preConstructionChecks}
        togglePreConstructionCheck={review.togglePreConstructionCheck}
      />
      <CertificateTracker
        certificateTracker={review.certificateTracker}
        setCertificateStatus={review.setCertificateStatus}
      />
    </>
  );
}

function ManualCompliance() {
  const draft = useBoqWizardStore();
  return <Compliance review={draft} locationType={draft.projectDetails.locationType} />;
}

/**
 * The finished estimate. The BOQ and its actions come first; compliance and
 * documents follow as closed sections. They used to be tabs beside the BOQ in
 * the header, which gave three secondary destinations the same weight as the
 * estimate itself and pushed the Save row to the bottom of a long page.
 */
export default function ReviewWorkspace({ title, description, sourceLabel, primary, actions, planReview, projectId, onSave, isSaving }: ReviewWorkspaceProps) {
  // Rendered only once opened: DocumentsTab fetches the project's files on
  // mount, and nobody who leaves the section closed needs that request.
  const [documentsOpened, setDocumentsOpened] = useState(false);

  return (
    <section className={styles.workspace}>
      <header className={styles.header}>
        <h2>{title}</h2>
        <p><span className={styles.description}>{description} </span><span className={styles.source}>{sourceLabel}.</span></p>
      </header>

      {actions}

      <div className={styles.content}>{primary}</div>

      <section aria-labelledby="review-more-title" className={styles.more}>
        <h3 id="review-more-title">Before you build</h3>
        <details className={styles.disclosure}>
          <summary>
            <span>
              <strong>Compliance checklist</strong>
              <span>Council procedures and stage certificates to track</span>
            </span>
            <CaretDown size={16} weight="bold" aria-hidden="true" />
          </summary>
          <div className={styles.panel}>
            {planReview
              ? <Compliance review={planReview} locationType={planReview.locationType} />
              : <ManualCompliance />}
          </div>
        </details>
        <details className={styles.disclosure} onToggle={(event) => { if (event.currentTarget.open) setDocumentsOpened(true); }}>
          <summary>
            <span>
              <strong>Project documents</strong>
              <span>Plans, approvals and receipts kept with the saved project</span>
            </span>
            <CaretDown size={16} weight="bold" aria-hidden="true" />
          </summary>
          <div className={styles.panel}>
            {projectId ? (documentsOpened && <DocumentsTab projectId={projectId} />) : (
              <div className={styles.documents}>
                <h4>Save your project to add documents</h4>
                <p>Your saved project keeps the actual plans, approvals and receipts, ready to open or download later.</p>
                {onSave && <Button onClick={onSave} loading={isSaving} variant="secondary">Save project to add documents</Button>}
              </div>
            )}
          </div>
        </details>
      </section>
    </section>
  );
}
