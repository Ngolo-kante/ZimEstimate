'use client';

import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { Plus } from '@phosphor-icons/react';

/** Title, and the ways to start something new. */
export default function ProjectsHeader({ canCreateProject, empty }: { empty: boolean; canCreateProject: () => boolean }) {
    const router = useRouter();
    const allowed = canCreateProject();
    return (
        <header className="projects-header">
            <div>
                <h1>My projects</h1>
            </div>
            <div className="projects-header-actions">
                {/* The start page lists every kind of estimate — full house,
                    by stage, from a plan, solar, borehole and the rest —
                    rather than dropping straight into the house builder. */}
                <Button
                    icon={<Plus size={18} weight="bold" />}
                    disabled={!allowed}
                    title={!allowed ? 'Project limit reached. Upgrade to Pro.' : ''}
                    onClick={() => router.push('/estimate?from=projects')}
                >
                    {empty ? 'Start an estimate' : 'New project'}
                </Button>
            </div>
        </header>
    );
}
