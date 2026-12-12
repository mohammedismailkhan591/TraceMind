import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import LandingPage from "../components/landing/LandingPage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TraceMind — Your Memory. Organized. Found Instantly.",
  description:
    "Capture your ideas, organize important information, remember deadlines, and find anything instantly with your personal AI-powered memory workspace.",
};

async function hasActiveSession() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return false;
  }

  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Cookies cannot be set from a Server Component render; the
            // session is refreshed by middleware on the next request.
          }
        },
      },
    });

    const { data } = await supabase.auth.getUser();
    return Boolean(data.user);
  } catch {
    return false;
  }
}

export default async function HomePage() {
  if (await hasActiveSession()) {
    redirect("/dashboard");
  }

  return <LandingPage />;
}
