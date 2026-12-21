import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Order Food Over MCP",
  description:
    "AI-native food delivery with a Streamable HTTP MCP server, strict code-level diet/allergen guardrails, and streaming Genie chat.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fafaf7] text-stone-900 antialiased">
        {children}
      </body>
    </html>
  );
}
