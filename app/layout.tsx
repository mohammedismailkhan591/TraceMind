import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Sora } from "next/font/google";
import "./globals.css";
import "./tm-unified.css";
import AppShell from "../components/AppShell";
import ThemeProvider from "../components/ThemeProvider";
import StartupIntro from "../components/StartupIntro";

const sora = Sora({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-sora",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TraceMind",
  applicationName: "TraceMind",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "TraceMind", statusBarStyle: "default" },
  icons: { icon: "/tracemind-icon.svg", apple: "/tracemind-icon.svg" },
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="en" className={sora.variable} data-scroll-behavior="smooth" data-tm-splash="active" suppressHydrationWarning>
      <head>
        <link rel="preload" href="/tracemind-ai-head.webp" as="image" type="image/webp" fetchPriority="high" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var p=location.pathname;var u=['/login','/signup','/forgot-password','/reset-password','/verify-email','/confirm','/auth'];var utility=u.some(function(x){return p===x||p.indexOf(x+'/')===0});var seen=false;try{seen=sessionStorage.getItem('tracemind-startup-seen')==='1';}catch(e){}if(utility||seen){document.documentElement.dataset.tmSplashSkip='true';delete document.documentElement.dataset.tmSplash;}})();`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var root=document.documentElement;try{var t=localStorage.getItem('tracemind-theme')||'system';var m=window.matchMedia('(prefers-color-scheme: dark)');var resolved=t==='system'?(m.matches?'dark':'light'):t;root.dataset.theme=resolved;root.dataset.themePreference=t;}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <ThemeProvider>
          <StartupIntro>
            <AppShell>{children}</AppShell>
          </StartupIntro>
        </ThemeProvider>
      </body>
    </html>
  );
}
