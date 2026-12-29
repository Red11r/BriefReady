'use client';

import { LandingView } from '@/components/landing/LandingView';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';

export default function HomePage() {
  const { hasAnySavedContent } = useWorkspace();

  return <LandingView hasActiveSession={hasAnySavedContent} />;
}
