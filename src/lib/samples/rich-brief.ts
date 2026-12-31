import type { SampleBrief } from '@/lib/contracts';

const RAW_TEXT =
  'Subject: Website Redesign & Launch Brief — GreenLeaf Diagnostics\n\n' +
  'Goal: Redesign our clinic marketing and appointment booking website to increase online lab-test bookings by 30% in Q2.\n\n' +
  'Target Audience: Urban working professionals and senior citizens in Pune (ages 28-65) booking preventive health checkups on mobile.\n\n' +
  'Platform: Responsive web application (desktop + mobile browser); no native app needed.\n\n' +
  'Deliverables: 6 core pages (Home, Test Packages, Individual Test Detail, Booking Flow, Clinic Locations, Contact), admin-editable pricing table via CMS, confirmation emails, and basic SEO metadata.\n\n' +
  'Budget: ₹2,80,000 to ₹3,20,000 (inclusive of design, development, and 30 days of post-launch bug fixes).\n\n' +
  'Timeline: Kickoff May 5, wireframes by May 16, staging demo by June 13, and public launch by June 27.\n\n' +
  'Tech Preference: Next.js with Tailwind CSS, deployed on Vercel, using Sanity CMS for test packages.\n\n' +
  'Constraints: Must meet WCAG 2.1 AA contrast and keyboard accessibility, load under 2.5s on 4G mobile, and keep patient contact forms compliant with DPDP notice wording. Hosting region must be India (Mumbai).';

export const richBriefSample: SampleBrief = {
  id: 'rich-brief',
  title: 'Rich Website Brief',
  tag: 'High Readiness',
  description:
    'Well-specified clinic redesign brief covering goal, audience, platform, deliverables, budget, timeline, tech stack, and constraints.',
  rawText: RAW_TEXT,
};
