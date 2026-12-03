import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";

export async function POST() {
  try {
    const userClient = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await userClient.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "You must be signed in to delete your data." },
        { status: 401 }
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serverKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY;

    if (!url || !serverKey) {
      return NextResponse.json(
        { success: false, error: "Server-side data deletion is not configured." },
        { status: 500 }
      );
    }

    const admin = createClient(url, serverKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    const userId = user.id;

    // Collect storage paths from memory_assets before deleting DB rows.
    const { data: memoryAssets, error: assetLookupError } = await admin
      .from("memory_assets")
      .select("storage_path")
      .eq("user_id", userId);

    if (assetLookupError) {
      throw new Error(`Could not prepare uploaded files: ${assetLookupError.message}`);
    }

    const memoryAssetPaths = (memoryAssets ?? [])
      .map((item) => item.storage_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0);

    // Get profile avatar path from profiles table.
    const { data: profile } = await admin
      .from("profiles")
      .select("avatar_url")
      .eq("id", userId)
      .maybeSingle();

    const avatarPath =
      profile?.avatar_url && !/^https?:\/\//i.test(profile.avatar_url)
        ? profile.avatar_url.includes("/profile-avatars/")
          ? profile.avatar_url.split("/profile-avatars/")[1] || ""
          : profile.avatar_url
        : null;

    const avatarStoragePath = avatarPath || null;

    // Delete storage files from memory-assets bucket.
    if (memoryAssetPaths.length > 0) {
      const { error: memoryRemoveError } = await admin.storage
        .from("memory-assets")
        .remove(memoryAssetPaths);

      if (memoryRemoveError) {
        console.error("Could not remove memory assets:", memoryRemoveError.message);
      }
    }

    // Delete avatar from profile-avatars bucket.
    if (avatarStoragePath) {
      const { error: avatarRemoveError } = await admin.storage
        .from("profile-avatars")
        .remove([avatarStoragePath]);

      if (avatarRemoveError) {
        console.error("Could not remove avatar:", avatarRemoveError.message);
      }
    }

    // Delete all workspace data tables. Service role bypasses RLS.
    // Supabase Auth account is intentionally NOT deleted.
    // Deletion order respects foreign-key constraints:
    //   child tables first, then parents (ON DELETE CASCADE handles memory_tags
    //   and notification_deliveries automatically).
    const tables = [
      { table: "assistant_messages", column: "user_id" },
      { table: "assistant_conversations", column: "user_id" },
      { table: "push_subscriptions", column: "user_id" },
      { table: "calendar_events", column: "user_id" },
      { table: "action_items", column: "user_id" },
      { table: "opportunities", column: "user_id" },
      { table: "achievements", column: "user_id" },
      { table: "reminders", column: "user_id" },
      { table: "memory_assets", column: "user_id" },
      { table: "memories", column: "user_id" },
      { table: "tags", column: "user_id" },
      { table: "notification_preferences", column: "user_id" },
      { table: "profiles", column: "id" },
    ];

    for (const { table, column } of tables) {
      const { error } = await admin.from(table).delete().eq(column, userId);
      if (error) {
        throw new Error(`Could not delete ${table}: ${error.message}`);
      }
    }

    return NextResponse.json({
      success: true,
      message:
        "All your TraceMind data has been deleted. Your account login credentials remain intact.",
    });
  } catch (error) {
    console.error("Data deletion error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Data deletion failed.",
      },
      { status: 500 }
    );
  }
}
