import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Caspiy-MES",
  description: "Производственная MES-система Caspiy",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
