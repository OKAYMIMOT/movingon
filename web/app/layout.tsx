import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./styles.css";
export const metadata: Metadata = { title: "MovingOn", description: "A thoughtful way to manage an estate clearance." };
export default function RootLayout({ children }: { children: ReactNode }) { return <html lang="en" suppressHydrationWarning><body suppressHydrationWarning>{children}</body></html>; }
