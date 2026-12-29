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
  response: {
    source: 'sample-cache',
    phaseBStatus: 'ok',
    verificationMeta: {
      totalSpans: 6,
      exactCount: 6,
      normalizedCount: 0,
      unverifiedCount: 0,
      downgradedItemIds: [],
      durationMs: 9,
      clashRuleCount: 2,
    },
    analysis: {
      isProjectRequest: true,
      detectedProjectType: 'mobile_app',
      spans: [
        {
          id: 'ce-sp-1',
          quote: 'full Swiggy-like food delivery clone',
          start: 20,
          end: 56,
          offsetHint: 20,
          kind: 'clash',
          linkedItemIds: ['ce-fld-goal', 'ce-cf-budget'],
          verificationStatus: 'exact',
        },
        {
          id: 'ce-sp-2',
          quote:
            'customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates',
          start: 62,
          end: 157,
          offsetHint: 62,
          kind: 'fact',
          linkedItemIds: ['ce-fld-deliverables', 'ce-chk-customer', 'ce-chk-partner', 'ce-chk-gps', 'ce-cf-timeline'],
          verificationStatus: 'exact',
        },
        {
          id: 'ce-sp-3',
          quote: 'live in production by this Friday',
          start: 177,
          end: 210,
          offsetHint: 177,
          kind: 'clash',
          linkedItemIds: ['ce-fld-timeline', 'ce-cf-timeline'],
          verificationStatus: 'exact',
        },
        {
          id: 'ce-sp-4',
          quote: '₹15,000 fixed',
          start: 251,
          end: 264,
          offsetHint: 251,
          kind: 'clash',
          linkedItemIds: ['ce-fld-budget', 'ce-cf-budget'],
          verificationStatus: 'exact',
        },
        {
          id: 'ce-sp-5',
          quote: 'scales to 50,000 users on day one',
          start: 310,
          end: 343,
          offsetHint: 310,
          kind: 'clash',
          linkedItemIds: ['ce-fld-constraints', 'ce-chk-scale'],
          verificationStatus: 'exact',
        },
        {
          id: 'ce-sp-6',
          quote: 'works on both iOS and Android',
          start: 348,
          end: 377,
          offsetHint: 348,
          kind: 'fact',
          linkedItemIds: ['ce-fld-platform', 'ce-chk-mobile'],
          verificationStatus: 'exact',
        },
      ],
      ambiguousItems: [
        {
          id: 'ce-amb-demo',
          term: 'live in production by this Friday',
          reason:
            'Mentions both production launch and an investor demo — unclear whether a clickable demo prototype suffices.',
          spanId: 'ce-sp-3',
          origin: 'quote',
        },
      ],
      missingItems: [
        {
          id: 'ce-miss-stack',
          field: 'tech_stack',
          label: 'Tech stack & cloud hosting budget',
          reason: 'No backend stack, maps/GPS vendor key, or cloud hosting allowance stated for 50,000-user scale.',
          severity: 'blocker',
        },
        {
          id: 'ce-miss-payments',
          field: 'payments',
          label: 'Payments & payout flow',
          reason: 'Food delivery checkout, refunds, and restaurant/rider payouts are not specified.',
          severity: 'warning',
        },
        {
          id: 'ce-miss-stores',
          field: 'app_store_accounts',
          label: 'Apple / Google developer accounts',
          reason: 'App Store review timelines alone typically exceed a Friday deadline.',
          severity: 'warning',
        },
        {
          id: 'ce-miss-assets',
          field: 'design_assets',
          label: 'Existing brand kit or wireframes',
          reason: 'Unclear whether UI designs or logo/menu data already exist.',
          severity: 'info',
        },
      ],
      fields: [
        {
          id: 'ce-fld-goal',
          key: 'goal',
          label: 'Project Goal',
          value: 'Full Swiggy-like food delivery clone.',
          origin: 'quote',
          spanIds: ['ce-sp-1'],
        },
        {
          id: 'ce-fld-platform',
          key: 'platform',
          label: 'Platform',
          value: 'iOS and Android',
          origin: 'quote',
          spanIds: ['ce-sp-6'],
        },
        {
          id: 'ce-fld-deliverables',
          key: 'deliverables',
          label: 'Deliverables',
          value:
            'Customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates.',
          origin: 'quote',
          spanIds: ['ce-sp-2'],
        },
        {
          id: 'ce-fld-budget',
          key: 'budget',
          label: 'Budget',
          value: '₹15,000 fixed (no extra charges)',
          origin: 'quote',
          spanIds: ['ce-sp-4'],
        },
        {
          id: 'ce-fld-timeline',
          key: 'timeline',
          label: 'Timeline',
          value: 'Live in production by this Friday',
          origin: 'quote',
          spanIds: ['ce-sp-3'],
        },
        {
          id: 'ce-fld-constraints',
          key: 'constraints',
          label: 'Constraints',
          value: 'Must scale to 50,000 users on day one.',
          origin: 'quote',
          spanIds: ['ce-sp-5'],
        },
      ],
      checklist: [
        {
          id: 'ce-chk-customer',
          label: 'Customer ordering app',
          category: 'Deliverables',
          origin: 'quote',
          spanIds: ['ce-sp-2'],
          status: 'confirmed',
        },
        {
          id: 'ce-chk-partner',
          label: 'Restaurant partner dashboard',
          category: 'Deliverables',
          origin: 'quote',
          spanIds: ['ce-sp-2'],
          status: 'confirmed',
        },
        {
          id: 'ce-chk-gps',
          label: 'Rider GPS tracking & live order updates',
          category: 'Deliverables',
          origin: 'quote',
          spanIds: ['ce-sp-2'],
          status: 'confirmed',
        },
        {
          id: 'ce-chk-mobile',
          label: 'iOS and Android support',
          category: 'Platform',
          origin: 'quote',
          spanIds: ['ce-sp-6'],
          status: 'confirmed',
        },
        {
          id: 'ce-chk-scale',
          label: '50,000 day-one user scalability requirement',
          category: 'Non-Functional',
          origin: 'quote',
          spanIds: ['ce-sp-5'],
          status: 'tbc',
        },
        {
          id: 'ce-chk-demo-split',
          label: 'Separate clickable investor demo from full production build',
          category: 'Suggested Check',
          origin: 'ai_suggestion',
          spanIds: [],
          status: 'tbc',
        },
      ],
      questions: [
        {
          id: 'ce-q-1',
          rank: 1,
          prompt:
            'Your brief asks for a full Swiggy-like multi-app platform live by Friday for ₹15,000 fixed. Which trade-off should we lock first?',
          whyItMatters:
            'Scope, deadline, and budget directly contradict — delivery cannot proceed honestly without picking a feasible constraint set.',
          linkedGapIds: ['ce-cf-budget', 'ce-cf-timeline', 'ce-amb-demo'],
          options: [
            {
              id: 'ce-q-1-a',
              label: 'A',
              text: 'Keep Friday + ₹15,000 → clickable investor-demo prototype with mocked orders',
              impact: 'Unblocks Friday pitch cleanly; zero live backend or store release.',
            },
            {
              id: 'ce-q-1-b',
              label: 'B',
              text: 'Revise timeline to 3–5 weeks + higher budget → single-flow web MVP',
              impact: 'Delivers real ordering flow without triple-app GPS complexity.',
            },
            {
              id: 'ce-q-1-c',
              label: 'C',
              text: 'Keep full Swiggy-like scope → re-estimate multi-month phased budget & roadmap',
              impact: 'Requires full discovery, cloud infra, and store review timelines.',
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
        {
          id: 'ce-q-2',
          rank: 2,
          prompt: 'How should iOS + Android support be delivered given the tight timeline and store reviews?',
          whyItMatters: 'Native builds and App Store / Play Store reviews cannot be completed by this Friday.',
          linkedGapIds: ['ce-miss-stores'],
          options: [
            {
              id: 'ce-q-2-a',
              label: 'A',
              text: 'Mobile-first responsive web demo (opens instantly on any phone link)',
              impact: 'Zero app-store bottleneck for the investor demo.',
            },
            {
              id: 'ce-q-2-b',
              label: 'B',
              text: 'Cross-platform mobile build (e.g., internal preview only after sprint)',
              impact: 'Single codebase, still requires multi-week build and QA.',
            },
            {
              id: 'ce-q-2-c',
              label: 'C',
              text: 'Separate native iOS and Android production apps in a later phase',
              impact: 'Highest cost and longest schedule.',
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
        {
          id: 'ce-q-3',
          rank: 3,
          prompt: 'Is 50,000-user day-one scaling a hard launch requirement or a future target after funding?',
          whyItMatters: 'Load-tested infra, maps APIs, and realtime GPS sockets incur ongoing monthly fees outside ₹15,000.',
          linkedGapIds: ['ce-miss-stack', 'ce-chk-scale'],
          options: [
            {
              id: 'ce-q-3-a',
              label: 'A',
              text: 'Future post-funding target — demo uses sample/seeded data',
              impact: 'Avoids premature cloud architecture cost.',
            },
            {
              id: 'ce-q-3-b',
              label: 'B',
              text: 'Pilot launch for under 500 local users first',
              impact: 'Moderate hosting cost and simpler ops.',
            },
            {
              id: 'ce-q-3-c',
              label: 'C',
              text: 'Hard day-one requirement — quote cloud infra and load testing separately',
              impact: 'Adds recurring infrastructure and DevOps budget.',
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      conflicts: [
        {
          id: 'ce-cf-budget',
          type: 'budget_vs_scope',
          title: 'Budget vs. Scope Clash',
          summary:
            'A fixed ₹15,000 budget cannot cover a multi-role Swiggy-like food delivery platform (customer app, partner dashboard, rider GPS, live updates, iOS & Android).',
          rawClaims: [
            { claim: 'full Swiggy-like food delivery clone', spanId: 'ce-sp-1' },
            { claim: '₹15,000 fixed', spanId: 'ce-sp-4' },
          ],
          severity: 'blocker',
        },
        {
          id: 'ce-cf-timeline',
          type: 'timeline_vs_scope',
          title: 'Timeline vs. Scope Clash',
          summary:
            'Shipping all three apps with live GPS tracking to production by this Friday conflicts with engineering, QA, and app-store review lead times.',
          rawClaims: [
            {
              claim:
                'customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates',
              spanId: 'ce-sp-2',
            },
            { claim: 'live in production by this Friday', spanId: 'ce-sp-3' },
          ],
          severity: 'blocker',
        },
      ],
    },
  },
};
