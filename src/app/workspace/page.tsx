import type { Metadata } from 'next';
import { WorkspaceRouteView } from '@/components/workspace/WorkspaceRouteView';

export const metadata: Metadata = {
  title: 'Workspace — BriefReady',
  description:
    'Inspect verified quotes, Scope-Clash alerts, Readiness score, and blocker-ranked A/B/C questions.',
};

export default function WorkspacePage() {
  return <WorkspaceRouteView />;
}
