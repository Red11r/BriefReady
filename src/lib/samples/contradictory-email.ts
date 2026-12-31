import type { SampleBrief } from '@/lib/contracts';

const RAW_TEXT =
  'Hi team,\n\n' +
  'We need a full Swiggy-like food delivery clone with customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates.\n\n' +
  'This needs to be live in production by this Friday for our investor demo.\n\n' +
  'Total budget is ₹15,000 fixed (no extra charges please). Also make sure it scales to 50,000 users on day one and works on both iOS and Android.\n\n' +
  'Regards,\n' +
  'Ananya Mehta\n' +
  'SpiceRoute Foods';

export const contradictoryEmailSample: SampleBrief = {
  id: 'contradictory-email',
  title: 'Contradictory Email',
  tag: 'Scope-Clash',
  description:
    'Investor-demo email requesting a full Swiggy-like clone across iOS & Android by this Friday for ₹15,000 fixed.',
  rawText: RAW_TEXT,
};
