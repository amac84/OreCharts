import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = {
  title: "OreCharts — Junior Mining Drill Result Leaderboard",
  description:
    "Daily ranked drill results from Canadian junior miners (TSX, TSX-V, CSE). Spot the best intercepts before the stock moves.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider
      appearance={{
        variables: {
          colorPrimary: "#d4a017",
          colorBackground: "#0a0a0a",
          colorText: "#ededed",
          colorInputBackground: "#1a1a1a",
          colorInputText: "#ededed",
          borderRadius: "0.5rem",
        },
        elements: {
          card: "bg-[--color-muted] border border-[--color-border] shadow-xl",
          formButtonPrimary: "bg-[--color-accent] hover:bg-[--color-accent]/90",
        },
      }}
    >
      <html lang="en">
        <body className="min-h-screen flex flex-col">
          <Header />
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
            {children}
          </main>
          <Footer />
        </body>
      </html>
    </ClerkProvider>
  );
}
