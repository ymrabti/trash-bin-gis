import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "Bin register", description: "Trash bin inventory on GeoServer" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
