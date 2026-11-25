import type { Metadata } from "next";

// The console is private: never indexed and not linked from public navigation.
export const metadata: Metadata = {
  title: { template: "%s | Saveora editor console", default: "Saveora editor console" },
  robots: { index: false, follow: false },
};

export default function EditorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
