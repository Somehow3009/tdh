import "./globals.css";
import type { ReactNode } from "react";
import { CurrencyProvider } from "./lib/currency";
import ActionFeedbackCenter from "./components/ActionFeedbackCenter";
import { TDH_BRAND_IMAGE_URL } from "../shared/brand";

export const metadata = {
  title: "TDH Fast Estimation",
  description: "TD Shieldwood quotation estimation workspace",
  icons: {
    icon: [{ url: TDH_BRAND_IMAGE_URL, type: "image/png" }],
    shortcut: [TDH_BRAND_IMAGE_URL],
    apple: [{ url: TDH_BRAND_IMAGE_URL, type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="vi"><body><CurrencyProvider>{children}<ActionFeedbackCenter /></CurrencyProvider></body></html>;
}
