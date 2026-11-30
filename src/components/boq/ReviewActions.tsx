'use client';

import { CircleNotch, FileArrowDown, FloppyDisk, ShareNetwork } from '@phosphor-icons/react';
import { formatUsd } from '@/lib/format';
import styles from './ReviewActions.module.css';

interface ReviewActionsProps {
  totalUsd: number;
  itemCount: number;
  isSaving: boolean;
  signedIn: boolean;
  onSave: () => void;
  onShare: () => void;
  onDownload: () => void;
}

/**
 * The first thing on the finished estimate: what it comes to, and the three
 * things people came here to do with it. Save leads because only Save keeps
 * the work; Share and Download sit beside it at equal weight to each other.
 * These used to sit at the bottom of the page, under the fee form and the
 * whole BOQ table, which on a phone was three screens of scrolling away.
 */
export default function ReviewActions({ totalUsd, itemCount, isSaving, signedIn, onSave, onShare, onDownload }: ReviewActionsProps) {
  return (
    <section aria-label="Save, share or download this estimate" className={styles.bar}>
      <div className={styles.summary}>
        <span className={styles.label}>Estimated total</span>
        <strong className={styles.total}>{formatUsd(totalUsd, { wholeDollars: true })}</strong>
        <span className={styles.meta}>{itemCount.toLocaleString('en-US')} {itemCount === 1 ? 'line item' : 'line items'}</span>
      </div>

      <div className={styles.buttons}>
        <button type="button" onClick={onSave} disabled={isSaving} className={styles.save}>
          {isSaving
            ? <><CircleNotch size={18} weight="bold" className="animate-spin motion-reduce:animate-none" /> Saving</>
            : <><FloppyDisk size={18} weight="fill" /> Save project</>}
        </button>
        <button type="button" onClick={onShare} className={styles.secondary}>
          <ShareNetwork size={17} weight="bold" /> Share
        </button>
        <button type="button" onClick={onDownload} className={styles.secondary} aria-label="Download BOQ as PDF">
          <FileArrowDown size={17} weight="bold" /> Download BOQ
        </button>
      </div>

      {!signedIn && (
        <p className={styles.note}>Share and Download work without an account. Saving asks you to sign in so the project has somewhere to live.</p>
      )}
    </section>
  );
}
