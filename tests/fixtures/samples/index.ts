import type { AnalyzeResponse, SampleBrief } from '@/lib/contracts';
import { contradictoryEmailSample } from './contradictory-email';
import { hinglishWhatsappSample } from './hinglish-whatsapp';
import { oneLinerSample } from './one-liner';
import { richBriefSample } from './rich-brief';

export interface SampleFixture extends SampleBrief {
  response: AnalyzeResponse;
}

export const SAMPLE_FIXTURES: readonly SampleFixture[] = [
  hinglishWhatsappSample,
  contradictoryEmailSample,
  oneLinerSample,
  richBriefSample,
];

export function getSampleFixtureById(id: string): SampleFixture | undefined {
  return SAMPLE_FIXTURES.find((sample) => sample.id === id);
}

export {
  contradictoryEmailSample,
  hinglishWhatsappSample,
  oneLinerSample,
  richBriefSample,
};
