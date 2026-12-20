import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Nunito } from "next/font/google";
import "./globals.css";
import { AppProvider } from "@/components/AppContext";
import { SiteHeader } from "@/components/SiteHeader";
import { CommandPalette } from "@/components/CommandPalette";
import { EvidenceDrawer } from "@/components/EvidenceDrawer";
import { CompareDrawer } from "@/components/CompareDrawer";
import { FontSwitcher } from "@/components/FontSwitcher";
import { OpeningCurtain } from "@/components/OpeningCurtain";
import { Toaster } from "sonner";
import { SITE } from "@/lib/config";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const nunito = Nunito({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-rounded",
  display: "swap",
});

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
      className={`${jakarta.variable} ${nunito.variable}`}
    >
      <head>
        {/* Free commercial Chinese webfonts (smart-sliced CDN) */}
        <link
          rel="stylesheet"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/npm/misans@5.0.0/lib/Normal/MiSansVF.min.css"
        />
        <link
          rel="stylesheet"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css"
        />
        <link
          rel="stylesheet"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/npm/@chinese-fonts/dyh@3.0.0/dist/SmileySans-Oblique/result.css"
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
          <Toaster
            position="bottom-center"
            toastOptions={{
              style: {
                background: "#FFFDF9",
                border: "1px solid rgba(28, 53, 84, 0.16)",
                color: "#1C3554",
                fontFamily: "var(--font-sans)",
              },
            }}
          />
        </AppProvider>
      </body>
    </html>
  );
}
