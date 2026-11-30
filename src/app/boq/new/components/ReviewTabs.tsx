'use client';

import type { ReactNode } from 'react';
import ReviewWorkspace from '@/components/boq/ReviewWorkspace';
import BOQTable from './BOQTable';
import CostOverview from './CostOverview';
import { useBoqWizardStore } from '@/store/boqWizardStore';

export default function ReviewTabs({ projectId, onSave, isSaving, actions }: { projectId?: string; onSave: () => void; isSaving: boolean; actions?: ReactNode }) {
  const buildingType = useBoqWizardStore((state) => state.projectDetails.buildingType);
  return (
    <ReviewWorkspace
      projectId={projectId}
      onSave={onSave}
      actions={actions}
      isSaving={isSaving}
      sourceLabel={buildingType === 'double_storey' ? 'Created manually · double storey' : 'Created manually'}
      title="Review your BOQ and pricing"
      description="Save it to your projects, share it or download the BOQ. Every stage below can still be adjusted."
      primary={<div className="space-y-6"><CostOverview /><BOQTable /></div>}
    />
  );
}
