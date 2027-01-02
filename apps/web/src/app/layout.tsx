import type { Metadata } from "next";
import "@fontsource-variable/nunito";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { AppProvider } from "@/components/AppContext";
import { SiteHeader } from "@/components/SiteHeader";
import { CommandPalette } from "@/components/CommandPalette";
import { EvidenceDrawer } from "@/components/EvidenceDrawer";
import { CompareDrawer } from "@/components/CompareDrawer";
import { FontSwitcher } from "@/components/FontSwitcher";
import { OpeningCurtain } from "@/components/OpeningCurtain";
import { SITE } from "@/lib/config";

export const metadata: Metadata = {
  title: `${SITE.nameZh} · ${SITE.nameEn} — ${SITE.taglineZh}`,
  description: SITE.description,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="zh-CN"
      data-font-preset="wenkai"
    >
      <head>
        {/* Default Chinese webfont only; alternative presets load on demand in FontSwitcher */}
        <link
          id="font-preset-wenkai"
          rel="stylesheet"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css"
        />
        <noscript>
          <style>{`#opening-curtain{display:none !important}`}</style>
        </noscript>
      </head>
      <body className="min-h-screen font-sans antialiased text-ink bg-paper">
        <AppProvider>
          <OpeningCurtain />
          <SiteHeader />
          <main className="min-h-[calc(100vh-64px)]">{children}</main>
          <CommandPalette />
          <EvidenceDrawer />
          <CompareDrawer />
          <FontSwitcher />
        </AppProvider>
      </body>
    </html>
  );
}
