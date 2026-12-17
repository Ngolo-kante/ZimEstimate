'use client';

import { formatUsd } from '@/lib/format';
import { projectMoney } from '@/lib/projects/budgetMath';
import { currentStageLabel, pendingItemsOf, stageLabels } from '@/lib/projects/listPresentation';
import Card, { CardHeader, CardTitle } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import SitePhotosPanel from '@/components/projects/SitePhotosPanel';
import { StageProgressCards } from '@/components/projects/StageProgressCards';
import type { ProjectView } from '@/components/projects/SidebarSpine';
import { useCurrency } from '@/components/ui/CurrencyToggle';
import { slopeLabel, soilLabel } from '@/lib/projects/siteLabels';
import type { ComplianceSummary } from '@/lib/compliance';
import type { PriceUpdate, PriceUpdateBatch } from '@/lib/projects/priceUpdates';
import type { PurchaseStats } from '@/lib/projects/workspaceStats';
import type { BOQCategory, BOQItem, Project, ProjectStageWithTasks, PurchaseRecord } from '@/lib/database.types';
import {
    CaretRight,
    ShareNetwork,
    UserPlus,
    MapPin,
    TrendUp,
    CheckCircle,
    PencilSimple,
} from '@phosphor-icons/react';

export interface OverviewViewProps {
    project: Project;
    projectId: string;
    stages: ProjectStageWithTasks[];
    items: BOQItem[];
    materialItems: BOQItem[];
    purchases: PurchaseRecord[];
    usageByItem: Record<string, number>;
    purchaseStats: PurchaseStats;
    completionRate: number;
    complianceSummary: ComplianceSummary;
    geotechDocumentSummary: { id: string; fileName: string; createdAt: string } | null;
    activeTab: BOQCategory;
    setActiveTab: (category: BOQCategory) => void;
    setActiveView: (view: ProjectView) => void;
    setSelectedItemForPurchase: (item: BOQItem) => void;
    isProjectOwner: boolean;
    canManageProject: boolean;
    onShare: () => void;
    onInvite: () => void;
    priceUpdates: PriceUpdate[];
    priceUpdatePreview: { names: string; retry?: PriceUpdateBatch['retry'] };
    isPriceUpdateLoading: boolean;
    onIgnorePriceUpdates: () => void;
    onApplyPriceUpdates: () => void;
}

/** The project's front page: progress, next purchases, summary and compliance. */
export default function OverviewView({
    project,
    projectId,
    stages,
    items,
    materialItems,
    purchases,
    purchaseStats,
    completionRate,
    complianceSummary,
    geotechDocumentSummary,
    activeTab,
    setActiveTab,
    setActiveView,
    setSelectedItemForPurchase,
    isProjectOwner,
    canManageProject,
    onShare,
    onInvite,
    priceUpdates,
    priceUpdatePreview,
    isPriceUpdateLoading,
    onIgnorePriceUpdates,
    onApplyPriceUpdates,
}: OverviewViewProps) {
    const { exchangeRate, formatPrice } = useCurrency();
    const { names, retry } = priceUpdatePreview;
    const totalOnly = retry && priceUpdates.length === 0;
    const priceStages = new Map(priceUpdates.length ? items.map(item => [item.id, stageLabels[item.category as BOQCategory]?.short]) : []);
    const pendingItems = pendingItemsOf(materialItems, purchases);
    const money = projectMoney({
        estimateUsd: purchaseStats.estimatedTotal,
        limitUsd: project.budget_target_usd,
        spentUsd: purchaseStats.actualSpent,
    });
    const balance = money.budgetUsd - money.spentUsd;
    // Same wording and colour as the project's badge on My projects.
    const stageLabel = currentStageLabel(project, stages);
    const stageStatus = /(?:^| · )complete(?:d)?$/i.test(stageLabel) ? 'complete'
        : /^(?:active)$| · in progress$/i.test(stageLabel) ? 'in-progress'
        : project.status === 'draft' ? 'draft' : 'neutral';
    return (
        <div className="overview-view space-y-8 max-w-6xl mx-auto">
            <div className="overview-header">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-primary font-heading break-words">{project.name}</h1>
                    <div className="flex items-center gap-2 text-sm text-secondary mt-1">
                        <MapPin size={16} />
                        {project.location || 'No location set'}
                        <span className="mx-2">•</span>
                        <span className="project-stage-pill" data-status={stageStatus}>
                            <span className="status-dot" aria-hidden="true" />
                            {stageLabel}
                        </span>
                    </div>
                </div>
                <div className="overview-actions">
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onShare()}
                        icon={<ShareNetwork size={16} />}
                    >
                        Share
                    </Button>
                    {isProjectOwner && (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onInvite()}
                            icon={<UserPlus size={16} />}
                        >
                            Invite
                        </Button>
                    )}
                    {canManageProject && (
                        <Button
                            size="sm"
                            variant="secondary"
                            icon={<PencilSimple size={16} />}
                            onClick={() => setActiveView('settings')}
                            aria-label="Edit project"
                        >
                            <span className="overview-edit-desktop">Edit project</span><span className="overview-edit-mobile">Edit</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Project Progress/Timeline */}
            <section>
                <h3 className="section-title mb-4">Construction progress</h3>
                <StageProgressCards
                    stages={stages}
                    items={items} purchases={purchases}
                    activeStage={activeTab}
                    onStageClick={(category) => {
                        setActiveTab(category);
                        setActiveView('boq');
                    }}
                />
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 lg:gap-8">
                {/* Left Column - Next Steps */}
                <div className="lg:col-span-2 space-y-8">
                    {/* Next Steps */}
                    <section className="overview-card">
                        <h3 className="text-lg font-bold text-primary mb-4 font-heading">Next steps</h3>
                        <div className="next-step-list">
                            {pendingItems.slice(0, 5).map((item, index) => (
                                <div key={item.id} className={`next-step-item${index >= 3 ? ' hidden md:flex' : ''}`}>
                                    <div className="next-step-text">
                                        <span className="next-step-name">{item.material_name}</span>
                                        <span className="next-step-meta">
                                            {stageLabels[item.category as BOQCategory]?.short ?? item.category}
                                            {' · '}{Number(item.quantity).toLocaleString('en-US')} {item.unit}
                                            {' · '}{formatPrice(
                                                Number(item.quantity) * Number(item.unit_price_usd),
                                                Number(item.quantity) * Number(item.unit_price_usd) * exchangeRate
                                            )}
                                        </span>
                                    </div>
                                    <Button size="sm" variant="secondary" onClick={() => {
                                        setSelectedItemForPurchase(item);
                                        setActiveView('procurement');
                                    }}>
                                        Purchase
                                    </Button>
                                </div>
                            ))}
                            {pendingItems.length === 0 && (
                                <div className="text-center py-8 text-secondary">
                                    <CheckCircle size={32} className="mx-auto mb-2 text-[var(--color-success-fg)]" />
                                    <p>All items purchased! Great job.</p>
                                </div>
                            )}
                            {pendingItems.length > 3 && (
                                <button
                                    className={`view-all-btn${pendingItems.length <= 5 ? ' md:hidden' : ''}`}
                                    onClick={() => setActiveView('procurement')}
                                >
                                    View all {pendingItems.length} pending items
                                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </section>
                </div>

                {/* Right Column - Summary Stats */}
                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Project summary</CardTitle>
                        </CardHeader>
                        <div className="space-y-4">
                            <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                                <span className="text-sm text-secondary">BOQ estimate</span>
                                <span className="font-bold text-primary">
                                    {formatPrice(purchaseStats.estimatedTotal, purchaseStats.estimatedTotal * exchangeRate)}
                                </span>
                            </div>
                            <div className="flex justify-between items-center gap-3 py-2 border-b border-border-light">
                                <span className="text-sm text-secondary">Spent so far</span>
                                <span className="font-bold text-primary">{formatPrice(purchaseStats.actualSpent, purchaseStats.actualSpent * exchangeRate)}</span>
                            </div>
                            {project.budget_target_usd ? (
                                <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                                    <span className="text-sm text-secondary">Budget limit</span>
                                    <span className="font-bold text-primary">
                                        {formatPrice(project.budget_target_usd, project.budget_target_usd * exchangeRate)}
                                    </span>
                                </div>
                            ) : null}
                            {money.budgetUsd > 0 && (
                                <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                                    <span className="text-sm text-secondary">
                                        {money.basis === 'limit'
                                            ? balance < 0 ? 'Over budget limit' : 'Budget remaining'
                                            : balance < 0 ? 'Spent over estimate' : 'Still to fund'}
                                    </span>
                                    <strong className={balance < 0 ? 'text-[var(--color-error)]' : 'text-primary'}>
                                        {formatPrice(Math.abs(balance), Math.abs(balance) * exchangeRate)}
                                    </strong>
                                </div>
                            )}
                            <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                                <span className="text-sm text-secondary">Material lines</span>
                                <span className="font-medium text-primary">{materialItems.length} items</span>
                            </div>
                            <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                                <span className="text-sm text-secondary">Material items purchased</span>
                                <span className="font-medium text-primary">{completionRate}%</span>
                            </div>

                        </div>
                    </Card>



                </div>
            </div>
            <div className="space-y-3">
                {(priceUpdates.length > 0 || totalOnly) && (
                    <Card>
                        <CardHeader>
                            <CardTitle>
                                <span className="flex items-center gap-2">
                                    <span className="icon-tile shrink-0 p-2 rounded-lg" aria-hidden="true">
                                        <TrendUp size={18} weight="duotone" />
                                    </span>
                                    {retry ? 'Price update incomplete' : 'Price updates available'}
                                </span>
                            </CardTitle>
                        </CardHeader>
                        {retry ? (
                            <div role="status" className="text-sm text-[var(--color-warning-fg)] break-words">
                                {totalOnly ? (
                                    <p>All line prices are saved. We couldn’t confirm the project total.</p>
                                ) : (
                                    <p>
                                        {retry.verify === 'lines' ? 'Prices to verify' : 'Prices still to save'} ({priceUpdates.length}) · {names}.
                                        {retry.totalPending && ' The project total also needs updating.'}
                                    </p>
                                )}
                                {retry.verify && <p>Retry will check what was saved first.</p>}
                            </div>
                        ) : (
                            <p className="text-sm text-secondary break-words">
                                New market prices detected for {names}.
                                Applying updates will change your estimated totals.
                            </p>
                        )}
                        {!totalOnly && (
                            <details key={retry ? 'retry' : 'compare'} open={Boolean(retry)} className="mt-3 text-sm break-words">
                                <summary className="cursor-pointer min-h-11 py-3 font-semibold">
                                    {retry ? 'Remaining changes (USD)' : 'Compare market rates (USD)'}
                                </summary>
                                <ul className="divide-y divide-border-light">
                                    {priceUpdates.map(update => {
                                        const date = new Date(update.lastUpdated);
                                        const stage = priceStages.get(update.itemId);
                                        return <li key={update.itemId} className="py-2">
                                            <strong>{update.materialName}</strong>{stage && ` · ${stage}`}
                                            <p className="tabular-nums">
                                                {update.currentPriceUsd === update.newPriceUsd
                                                    ? `${formatUsd(update.newPriceUsd)} · ZWG rate pending`
                                                    : <>{update.currentPriceUsd > 0 ? formatUsd(update.currentPriceUsd) : 'Unpriced'}
                                                        {' → '}{formatUsd(update.newPriceUsd)}</>}
                                            </p>
                                            <p className="text-secondary">{!update.lastUpdated || Number.isNaN(date.getTime()) ? 'Date unavailable'
                                                : 'Market rate updated ' + date.toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'Africa/Harare' })}</p>
                                        </li>;
                                    })}
                                </ul>
                            </details>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                            <Button size="sm" className="min-h-11" variant="secondary" onClick={onIgnorePriceUpdates} disabled={isPriceUpdateLoading}>
                                Ignore
                            </Button>
                            <Button size="sm" className="min-h-11" onClick={onApplyPriceUpdates} loading={isPriceUpdateLoading}>
                                {totalOnly ? 'Retry total' : retry ? 'Retry remaining updates' : 'Apply updates'}
                            </Button>
                        </div>
                    </Card>
                )}

                <Card>
                    <CardHeader>
                        <CardTitle>Compliance</CardTitle>
                    </CardHeader>
                    <div className="space-y-4">
                        <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                            <span className="text-sm text-secondary">Certificates</span>
                            <span className="font-medium text-primary">
                                {complianceSummary.doneCerts}/{complianceSummary.totalCerts}
                            </span>
                        </div>
                        <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-border-light">
                            <span className="text-sm text-secondary">Admin tasks</span>
                            <span className="font-medium text-primary">
                                {complianceSummary.doneTasks}/{complianceSummary.totalTasks}
                            </span>
                        </div>
                        {complianceSummary.next ? (
                            <div className="text-xs">
                                <span className="text-secondary">Next {complianceSummary.next.type === 'Certificate' ? 'certificate' : 'task'}: </span>
                                <span className="font-medium text-primary">{complianceSummary.next.label}</span>
                                <span className="text-secondary"> · {complianceSummary.next.stageName}</span>
                            </div>
                        ) : complianceSummary.total > 0 ? (
                            <div className="text-xs font-medium text-[var(--pw-ink-green-700)]">All certificates and tasks are done.</div>
                        ) : (
                            <div className="text-xs text-secondary">No stages switched on yet.</div>
                        )}
                        <Button size="sm" variant="secondary" className="w-full" onClick={() => setActiveView('compliance')}>
                            Open compliance
                        </Button>

                        <div className="pt-2 border-t border-border-light space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-secondary">Soil type</span>
                                <span className="font-medium text-primary">
                                    {soilLabel(project.soil_type) ?? 'Not set'}
                                </span>
                            </div>
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-secondary">Site slope</span>
                                <span className="font-medium text-primary">
                                    {slopeLabel(project.site_slope) ?? 'Not set'}
                                </span>
                            </div>
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-secondary">Geotech report</span>
                                <span className={`font-medium ${project.geotech_report_uploaded ? 'text-[var(--pw-ink-green-700)]' : 'text-[var(--pw-ink-slate-600)]'}`}>
                                    {project.geotech_report_uploaded ? 'Uploaded' : 'Not uploaded'}
                                </span>
                            </div>
                            {geotechDocumentSummary && (
                                <div className="text-xs text-secondary">
                                    {geotechDocumentSummary.fileName} ({new Date(geotechDocumentSummary.createdAt).toLocaleDateString()})
                                </div>
                            )}
                        </div>
                    </div>
                </Card>

                <SitePhotosPanel projectId={projectId} />
            </div>
        </div>
    );
}
