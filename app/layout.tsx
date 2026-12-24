import type { Metadata } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "@/components/theme-provider";
import { DemoModeProvider } from "@/components/demo/demo-mode-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const inter = localFont({ src: "../public/landing/inter.woff2", variable: "--font-sans", weight: "100 900" });
const serif = localFont({
  src: "../public/landing/instrument-serif-italic.woff2",
  variable: "--font-serif",
  style: "italic",
  weight: "400",
});

export const metadata: Metadata = {
  title: "ApplyPilot AI — application review workspace",
  description: "Import a job, let the AI engine tailor your materials and inspect the form, then review and approve every submission yourself.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${serif.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <TooltipProvider delayDuration={200}>
            <DemoModeProvider>
              {children}
              <Toaster />
            </DemoModeProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
