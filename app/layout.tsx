import type { Metadata } from "next";
import { Cal_Sans, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";

import { getBranding } from "@/lib/branding";
import { AccentProvider } from "@/components/workspace/accent-provider";
import { MotionProvider } from "@/components/workspace/motion-provider";
import { ThemeProvider } from "@/components/workspace/theme-provider";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// Cal Sans ships a single 400 cut that reads semibold — never stack
// font-medium/font-semibold on font-heading or browsers synthesize bold.
const calSans = Cal_Sans({
  variable: "--font-cal-sans",
  weight: "400",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export function generateMetadata(): Metadata {
  const b = getBranding();
  return { title: b.appNameLong, description: b.tagline };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${calSans.variable} ${geistMono.variable} h-full antialiased`}
      // next-themes sets the .dark class on <html> before hydration.
      suppressHydrationWarning
    >
      {/* suppressHydrationWarning: browser extensions (e.g. ColorZilla's
          cz-shortcut-listen) inject attributes onto <body> before hydration. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {/* Stamp the persisted accent on <html> before first paint (same
            technique next-themes uses for .dark) so a non-default accent
            never flashes lime. Keep the key in sync with lib/theme/accents. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var a=localStorage.getItem("round:accent");if(a&&a!=="lime")document.documentElement.dataset.accent=a}catch(e){}`,
          }}
        />
        <ThemeProvider>
          <AccentProvider>
            <MotionProvider>{children}</MotionProvider>
          </AccentProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
