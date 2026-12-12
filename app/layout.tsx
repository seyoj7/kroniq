import type { Metadata } from "next";
import "./globals.css";
import { Shell } from "./components/shell";

export const metadata: Metadata = {
  title: "Kroniq",
  description:
    "Lock ADA. Trade your claim. Keep the maturity. A non-custodial claim marketplace on Cardano Preprod.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
