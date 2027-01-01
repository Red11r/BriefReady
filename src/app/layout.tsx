import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Manrope } from 'next/font/google';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { WorkspaceProvider } from '@/components/workspace/WorkspaceProvider';
import './globals.css';

const chillax = localFont({
  src: './fonts/Chillax-Variable.woff2',
  weight: '200 700',
  style: 'normal',
  variable: '--font-chillax',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://briefready-unstable.vercel.app'),
  title: {
    default: 'BriefReady',
    template: '%s · BriefReady',
  },
  description:
    'Turn messy WhatsApp and email briefs into verified specs, blocker-ranked questions, and clean exports.',
  openGraph: {
    title: 'BriefReady',
    description:
      'Turn messy WhatsApp and email briefs into verified specs, blocker-ranked questions, and clean exports.',
    url: 'https://briefready-unstable.vercel.app',
    siteName: 'BriefReady',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BriefReady',
    description:
      'Turn messy WhatsApp and email briefs into verified specs, blocker-ranked questions, and clean exports.',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f5f7' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1217' },
  ],
};

const COLOR_SCHEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("color-scheme");var m=document.querySelector('meta[name="color-scheme"]');if(m&&(s==="light"||s==="dark")){m.content=s;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${chillax.variable} ${manrope.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta
          name="color-scheme"
          content="light dark"
          suppressHydrationWarning
        />
        <script
          dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }}
        />
      </head>
      <body className="min-h-screen bg-void font-sans text-ink antialiased selection:bg-ink/20 selection:text-ink">
        <WorkspaceProvider>{children}</WorkspaceProvider>
      </body>
    </html>
  );
}
