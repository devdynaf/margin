import type { Metadata, Viewport } from 'next';
import { ToastProvider } from '@/components/Toasts';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: 'Margin — offline notebook',
  description:
    'A local-first research notebook: grounded chat, flashcards, mind maps and study guides, powered entirely by your own Ollama model.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b0c0e',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
