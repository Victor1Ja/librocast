import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "librocast",
  description: "Turn DRM-free ebooks you own into a private podcast.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
