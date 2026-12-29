import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import "./globals.css";
import { currentLang } from "@/server/lang";
import { LOCALE } from "@/lib/lang";
import { LangProvider } from "@/components/lang";

const anek = localFont({ variable: "--font-anek", display: "swap", src: [
  { path: "../../assets/fonts/AnekLatin_400Regular.ttf", weight: "400" }, { path: "../../assets/fonts/AnekLatin_500Medium.ttf", weight: "500" },
  { path: "../../assets/fonts/AnekLatin_600SemiBold.ttf", weight: "600" }, { path: "../../assets/fonts/AnekLatin_700Bold.ttf", weight: "700" },
] });
export const metadata: Metadata = { title: { default: "Chessboard Society", template: "%s | Chessboard Society" }, description: "Maintenance, expenses and vehicles of the Kim F apartment building.", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#17365f" };

export default async function Root({ children }: { children: React.ReactNode }) {
  const lang = await currentLang();
  return <html lang={LOCALE[lang]} className={anek.variable}><body><LangProvider lang={lang}>{children}</LangProvider><Toaster position="top-center" toastOptions={{ style: { fontFamily: "inherit", fontSize: 16, borderRadius: 5, border: "1px solid #b9c2ce", color: "#1b2a41" } }} /></body></html>;
}
