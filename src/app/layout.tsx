import "./globals.css";
import type { ReactNode } from "react";
import { CurrencyProvider } from "./lib/currency";

export const metadata = {
  title: "TDH Fast Estimation",
  description: "TD Shieldwood quotation estimation workspace",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="vi"><body><CurrencyProvider>{children}</CurrencyProvider></body></html>;
}
