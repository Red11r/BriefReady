'use client';

import { useState } from 'react';
import { LandingSkeleton } from '@/components/landing/LandingSkeleton';
import { WorkspaceSkeleton } from '@/components/workspace/WorkspaceSkeleton';
import { getSampleById } from '@/lib/samples';

export default function HomePage() {
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);

  const selectedSample =
    selectedSampleId !== null ? getSampleById(selectedSampleId) : undefined;

  if (!selectedSample) {
    return <LandingSkeleton onSelectSample={setSelectedSampleId} />;
  }

  return (
    <WorkspaceSkeleton
      sample={selectedSample}
      onBack={() => setSelectedSampleId(null)}
    />
  );
}
