import './globals.css';

export const metadata = {
  title: 'BLAST ARENA: AI bomb brawler',
  description: 'Throw bombs, throw punches, knock the AI bots off the arena.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#0a0f1f',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
