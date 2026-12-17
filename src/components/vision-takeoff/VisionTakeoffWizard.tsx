'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { useVisionTakeoff } from '@/hooks/useVisionTakeoff';
import { useAuth } from '@/components/providers/AuthProvider';
import { motion, useReducedMotion } from 'framer-motion';
import UploadStep from './steps/UploadStep';
import PlanRecovery from './steps/PlanRecovery';
import AnalysisProgress from './steps/AnalysisProgress';
import { deferStep, focusStepHeading } from './StepLoadBoundary';
import PdfPageChooser from './PdfPageChooser';
import ProjectInfoStep from './steps/ProjectInfoStep';
import CalculationAnimation from './steps/CalculationAnimation';
import { clearVisionSave, pruneVisionSaves, resumeVisionSave, type PendingVisionSave } from '@/lib/vision/pendingSave';
import { readEstimateHandoff } from '@/lib/estimateHandoff';
import WorkflowProgress from '@/components/boq/WorkflowProgress';

const FloorPlanEditor = deferStep('the room editor', 'Back to upload', () => import('./FloorPlanEditor/FloorPlanEditor'));
const ConfigurationStep = deferStep('material choices', 'Back to project details', () => import('./steps/ConfigurationStep'));
const BOQResultsStep = deferStep('your estimate', 'Back to materials', () => import('./steps/BOQResultsStep'));

const VISION_STEPS = [
  { id: 'upload', label: 'Upload plan' },
  { id: 'verify', label: 'Check rooms' },
  { id: 'details', label: 'Project details' },
  { id: 'materials', label: 'Materials' },
  { id: 'review', label: 'Your estimate' },
];

/** Roughly how long each remaining step takes someone, in minutes; the reading itself is seconds. */
const MINUTES_LEFT = [5, 4, 2, 1, 0];

const VISION_STEP_INDEX = {
  upload: 0,
  analyzing: 0,
  editing: 1,
  project_info: 2,
  config: 3,
  calculating: 4,
  results: 4,
} as const;

export default function VisionTakeoffWizard() {
  const wizard = useVisionTakeoff();
  const { state } = wizard;
  const { user, isLoading } = useAuth();
  const progressStep = VISION_STEP_INDEX[state.step];
  const reduceMotion = useReducedMotion();
  const recovering = state.step === 'upload' && wizard.failure !== null && state.uploadedFile !== null;
  // One key per screen, so each change of screen is one transition.
  const screen = recovering ? 'recovery' : state.step;

  /* A new screen starts at its top with its heading in focus: a long verify
     screen used to leave the next one scrolled halfway down, and a screen
     reader was told nothing had changed. */
  const contentRef = useRef<HTMLDivElement>(null);
  const firstScreen = useRef(true);
  useEffect(() => {
    if (firstScreen.current) { firstScreen.current = false; return; }
    window.scrollTo({ top: 0, behavior: 'auto' });
    // Deferred screens focus their own heading when each download settles.
    if (screen !== 'editing' && screen !== 'config' && screen !== 'results') focusStepHeading(contentRef.current);
  }, [screen]);

  const handoffRead = useRef(false);
  useEffect(() => {
    if (handoffRead.current) return;
    handoffRead.current = true;
    pruneVisionSaves();
    const details = readEstimateHandoff('upload');
    if (details) wizard.updateProjectInfo({ name: details.name, location: details.location });
  }, [wizard]);

  const [pending, setPending] = useState<PendingVisionSave | null>(null);
  const [autoSave, setAutoSave] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  /** The page chooser is open, for a PDF of several pages. */
  const [choosingPage, setChoosingPage] = useState(false);
  const canChoosePage = state.uploadedFile?.type === 'application/pdf' && (wizard.pdfPage?.pages ?? 1) > 1;
  const openPageChooser = (event?: MouseEvent<HTMLButtonElement>) => {
    // Safari may leave focus on the body after a tap. Give the dialog a return target.
    event?.currentTarget.focus({ preventScroll: true });
    setChoosingPage(true);
  };
  const { restoreResults } = wizard;
  const ownerId = user?.id;
  useEffect(() => {
    if (isLoading || !ownerId || state.step !== 'upload' || state.uploadedFile) return;
    const controller = new AbortController();
    const { signal } = controller;
    resumeVisionSave(window.location.search, ownerId, signal).then(resumed => {
      if (signal.aborted || !resumed) return;
      restoreResults(resumed.draft.results);
      setPending(resumed.draft);
      setAutoSave(resumed.autoSave);
    }).catch(() => {
      if (!signal.aborted) setResumeError('Allow browser storage and reload this link to recover your estimate.');
    });
    return () => controller.abort();
  }, [isLoading, ownerId, state.step, state.uploadedFile, restoreResults]);

  const discardPending = () => {
    if (pending) {
      clearVisionSave(pending.id);
      window.history.replaceState(null, '', window.location.pathname);
    }
    setPending(null);
    setAutoSave(false);
  };

  return (
    <div className="vision-takeoff-wizard">
      <div className="vision-workflow-header">
        <div className="workflow-title-row">
          <div>
            <span>Estimate from your plan</span>
            <strong>{state.projectInfo.name || 'Floor plan estimate'}</strong>
          </div>
          {/* The manual builder also imports ReviewWorkspace. Keep it off the upload path. */}
          <Link href="/boq/new?method=manual" prefetch={false}>Use manual builder</Link>
        </div>
        <WorkflowProgress
          currentStep={progressStep}
          maxStepReached={progressStep}
          steps={VISION_STEPS}
          minutesRemaining={MINUTES_LEFT[progressStep] || undefined}
        />
      </div>

      <div className="vision-workflow-content" ref={contentRef}>
        {/* Each screen eases in. The one before it leaves at once: holding
            it back to fade out would keep a ready screen waiting, and the new
            heading could not take focus until it had gone. */}
        <motion.div
          key={screen}
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={reduceMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
        {/* PlanRecovery normally offers another page, except for size errors.
            A different sheet in the same set can still fit the upload limit. */}
        {recovering && canChoosePage && wizard.failure?.code === 'too_large' && (
          <button type="button" className="choose-smaller-page" onClick={openPageChooser}>
            Choose another page from this PDF
          </button>
        )}
        {recovering && wizard.failure && state.uploadedFile && (
          <PlanRecovery
            failure={wizard.failure}
            fileName={state.uploadedFile.name}
            planImageUrl={wizard.canShowPlan ? state.previewUrl : null}
            onRetry={wizard.retryUpload}
            onChooseFile={wizard.chooseAnotherFile}
            onMarkRooms={wizard.startManualMarking}
            onEnterArea={wizard.continueInManualBuilder}
            pdfPage={wizard.pdfPage}
            onChoosePage={canChoosePage ? openPageChooser : undefined}
          />
        )}

        {/* Upload Step */}
        {state.step === 'upload' && !recovering && (
          <UploadStep
            onFileSelect={wizard.handleFileUpload}
            error={state.error || resumeError}
            onDismissError={() => { setResumeError(null); wizard.dismissFailure(); }}
          />
        )}

        {/* Analysis Progress */}
        {state.step === 'analyzing' && (
          <AnalysisProgress
            onCancel={wizard.cancelAnalysis}
            retrying={wizard.analysisRetrying}
            phase={wizard.analysisPhase}
            planImageUrl={wizard.canShowPlan ? state.previewUrl : null}
            fileName={state.uploadedFile?.name}
          />
        )}

        {/* Floor Plan Editor */}
        {state.step === 'editing' && (
          <FloorPlanEditor
            rooms={state.editedRooms}
            walls={state.editedWalls}
            floorBoundary={state.floorBoundary}
            verifiedTotalAreaM2={state.verifiedTotalAreaM2}
            onFloorBoundaryChange={wizard.setFloorBoundary}
            onVerifiedTotalAreaChange={wizard.setVerifiedTotalArea}
            imageUrl={state.previewUrl}
            confidence={wizard.confidence}
            printed={state.analysisResult?.printed ?? null}
            readFromLabels={wizard.readFromLabels}
            backupReader={Boolean(state.analysisResult?.backupReader)}
            pdfPage={wizard.pdfPage}
            onChoosePdfPage={canChoosePage ? openPageChooser : undefined}
            markedByHand={wizard.markedByHand}
            secondReading={state.analysisResult?.secondReading ?? null}
            statedTotalFromPicture={state.analysisResult?.statedTotalAreaSource === 'ocr'}
            multiStorey={Boolean(state.analysisResult?.multiStorey)}
            totalArea={wizard.areas.rooms}
            onRoomUpdate={wizard.updateRoom}
            onRoomRemove={wizard.removeRoom}
            onRoomAdd={wizard.addRoom}
            onRoomsPlaced={wizard.placeRooms}
            doors={state.analysisResult?.doors ?? 0}
            windows={state.analysisResult?.windows ?? 0}
            onOpeningsChange={wizard.updatePlanOpenings}
            onUndo={wizard.undoPlanEdit}
            onRedo={wizard.redoPlanEdit}
            canUndo={wizard.canUndoPlanEdit}
            canRedo={wizard.canRedoPlanEdit}
            planRevision={wizard.planRevision}
            error={state.error}
            onRescan={wizard.rescanPlan}
            onCancelRescan={wizard.cancelRescan}
            rescanCandidate={wizard.rescanCandidate}
            isRescanning={wizard.isRescanning}
            rescanError={wizard.rescanError}
            onUseRescan={wizard.useRescanCandidate}
            onKeepCurrent={wizard.keepCurrentScan}
            onManualEntry={wizard.goToManualEntry}
            onConfirm={wizard.confirmDimensions}
            onBack={() => { discardPending(); wizard.clearFile(); }}
          />
        )}

        {/* Project Info */}
        {state.step === 'project_info' && (
          <ProjectInfoStep
            projectInfo={state.projectInfo}
            onUpdate={wizard.updateProjectInfo}
            onConfirm={wizard.confirmProjectInfo}
            onBack={() => wizard.goToStep('editing')}
          />
        )}

        {/* Configuration */}
        {state.step === 'config' && (
          <ConfigurationStep
            config={state.config}
            multiStorey={state.analysisResult?.multiStorey}
            groundFloorAreaM2={Math.round(wizard.areas.ground * 10) / 10}
            onUpdate={wizard.updateConfig}
            onConfirm={wizard.confirmConfig}
            onBack={() => wizard.goToStep('project_info')}
            extras={wizard.optionalExtras}
            onToggleExtra={wizard.toggleExtra}
          />
        )}

        {/* Calculation Animation */}
        {state.step === 'calculating' && (
          <CalculationAnimation
            rooms={state.editedRooms.length}
            floorAreaM2={wizard.areas.gross}
            lines={state.generatedBOQ.length}
          />
        )}

        {/* BOQ Results */}
        {state.step === 'results' && (
          <BOQResultsStep
            review={wizard.review}
            items={state.generatedBOQ}
            totals={wizard.boqTotals}
            projectInfo={state.projectInfo}
            areas={wizard.areas}
            config={state.config}
            editedRooms={state.editedRooms}
            onItemUpdate={wizard.updateBOQItem}
            onItemRemove={wizard.removeBOQItem}
            onBack={() => { setAutoSave(false); wizard.goToStep('config'); }}
            onStartOver={() => { discardPending(); wizard.reset(); }}
            pending={pending}
            onSaveFailure={(draft) => { setAutoSave(false); setPending(draft); }}
            autoSave={autoSave}
          />
        )}
        </motion.div>
      </div>

      {choosingPage && canChoosePage && state.uploadedFile && wizard.pdfPage && (
        <PdfPageChooser
          open={choosingPage}
          file={state.uploadedFile}
          currentPage={wizard.pdfPage.page}
          pages={wizard.pdfPage.pages}
          onClose={() => setChoosingPage(false)}
          onChoose={(page) => {
            setChoosingPage(false);
            // Preserve edited rooms on the current page. A failed read can be retried.
            if (recovering || page !== wizard.pdfPage?.page) wizard.readPdfPage(page);
          }}
        />
      )}

      <style jsx>{`
        .choose-smaller-page {
          display: block;
          margin: 0 auto 16px;
          min-height: 44px;
          padding: 8px 16px;
          border-radius: 8px;
          background: #1d4ed8;
          color: white;
          font-weight: 600;
          cursor: pointer;
        }

        .vision-takeoff-wizard {
          min-height: calc(100vh - 120px);
          margin: -32px -24px 0;
          padding-bottom: 72px;
          background: var(--pw-fill-f7f8fa);
        }

        .vision-workflow-header {
          padding: 22px max(24px, calc((100% - 1180px) / 2)) 20px;
          background: var(--pw-fill-ffffff);
          border-bottom: 1px solid var(--pw-line-d8e0eb);
        }

        .workflow-title-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 22px;
        }

        .workflow-title-row > div {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .workflow-title-row span {
          color: var(--pw-ink-1d5fbf);
          font-size: 0.75rem;
          font-weight: 700;
        }

        .workflow-title-row strong {
          color: var(--pw-ink-0f172a);
          font-size: 0.95rem;
        }

        .workflow-title-row :global(a) {
          flex: none;
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          color: var(--pw-ink-3d4a5c);
          font-size: 0.8125rem;
          font-weight: 600;
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .vision-workflow-content {
          width: min(100%, 1180px);
          margin: 0 auto;
          padding: 42px 24px 0;
        }

        @media (max-width: 640px) {
          .vision-takeoff-wizard {
            margin-top: -32px;
          }

          .vision-workflow-header {
            padding: 18px 20px 16px;
          }

          .workflow-title-row {
            margin-bottom: 16px;
          }

          .vision-workflow-content {
            padding: 28px 18px 0;
          }
        }
      `}</style>
    </div>
  );
}
