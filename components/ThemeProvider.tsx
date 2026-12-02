"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createClient, isSupabaseConfigured } from "../lib/supabase";

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const saved = localStorage.getItem("tracemind-theme") as "light" | "dark" | "system" | null;
    let preference = saved || "system";
    let changedDuringSession = false;
    let active = true;
    let authSubscription: { unsubscribe: () => void } | undefined;

    const apply = (theme: "light" | "dark" | "system") => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.dataset.themePreference = theme;
    };

    apply(preference);

    const handleSystemChange = () => {
      if (preference === "system") apply("system");
    };

    const handleThemeUpdated = (event: Event) => {
      const detail = (event as CustomEvent<"light" | "dark" | "system">).detail;
      if (detail) {
        changedDuringSession = true;
        preference = detail;
        localStorage.setItem("tracemind-theme", detail);
        apply(detail);
      }
    };

    media.addEventListener("change", handleSystemChange);
    window.addEventListener("tracemind-theme-updated", handleThemeUpdated);

    if (isSupabaseConfigured()) {
      const supabase = createClient();
      const loadProfileTheme = async (userId: string) => {
        const { data: profile } = await supabase.from("profiles").select("theme").eq("id", userId).maybeSingle();
        const theme = profile?.theme as "light" | "dark" | "system" | undefined;
        if (active && !changedDuringSession && theme) {
          preference = theme;
          localStorage.setItem("tracemind-theme", theme);
          apply(theme);
        }
      };
      void supabase.auth.getUser().then(({ data }) => {
        if (data.user) void loadProfileTheme(data.user.id);
      });
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) window.setTimeout(() => void loadProfileTheme(session.user.id), 0);
      });
      authSubscription = data.subscription;
    }

    setReady(true);

    return () => {
      active = false;
      authSubscription?.unsubscribe();
      media.removeEventListener("change", handleSystemChange);
      window.removeEventListener("tracemind-theme-updated", handleThemeUpdated);
    };
  }, []);

  return ready ? <>{children}</> : <>{children}</>;
}
