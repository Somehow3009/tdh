import "./globals.css";
import type { ReactNode } from "react";
import { CurrencyProvider } from "./lib/currency";
import ActionFeedbackCenter from "./components/ActionFeedbackCenter";
import PwaRegistration from "./components/PwaRegistration";

export const metadata = {
  title: "TDH Fast Estimation",
  description: "TD Shieldwood quotation estimation workspace",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.svg", type: "image/svg+xml" }],
    shortcut: ["/icons/icon-192.svg"],
    apple: [{ url: "/icons/icon-192.svg", type: "image/svg+xml" }],
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="vi"><body><CurrencyProvider>{children}<ActionFeedbackCenter /><PwaRegistration /></CurrencyProvider></body></html>;
}
