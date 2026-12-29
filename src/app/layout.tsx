import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'BriefReady — Client Brief Clarity Workspace',
  description:
    'Turn messy WhatsApp and email briefs into verified specs, blocker-ranked questions, and clean exports.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-surface-muted text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
