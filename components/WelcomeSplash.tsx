"use client";

import type { ReactNode } from "react";

// Startup rendering is intentionally centralized in StartupIntro.
// This compatibility export preserves imports during cleanup without creating
// another splash instance or startup trigger.
export default function WelcomeSplash({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
