import type { SampleBrief } from '@/lib/contracts';
import { contradictoryEmailSample } from './contradictory-email';
import { hinglishWhatsappSample } from './hinglish-whatsapp';
import { oneLinerSample } from './one-liner';
import { richBriefSample } from './rich-brief';

export const SAMPLES: readonly SampleBrief[] = [
  hinglishWhatsappSample,
  contradictoryEmailSample,
  oneLinerSample,
  richBriefSample,
];

export function getSampleById(id: string): SampleBrief | undefined {
  return SAMPLES.find((sample) => sample.id === id);
}
