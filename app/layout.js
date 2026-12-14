import './globals.css';

export const metadata = {
  title: 'DEFUSE: AI bomb squad',
  description: 'You can see the bomb. Your AI partner has the manual.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#111418',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
