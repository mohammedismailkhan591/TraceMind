"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase";
import {
  pushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "../../lib/push/client";
import styles from "./settings.module.css";

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);

  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [authProvider, setAuthProvider] = useState("Email");

  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [theme, setTheme] = useState<"light" | "dark" | "system">("system");
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState("");
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [emailNotifications, setEmailNotifications] = useState(true);
  const [deadlineReminders, setDeadlineReminders] = useState(true);
  const [weeklySummary, setWeeklySummary] = useState(false);
  const [pushNotifications, setPushNotifications] = useState(true);
  const [inAppNotifications, setInAppNotifications] = useState(true);
  const [notificationTimezone, setNotificationTimezone] =
    useState("Asia/Kolkata");
  const [pushStatus, setPushStatus] = useState("Checking browser support…");
  const [pushBusy, setPushBusy] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [deletingData, setDeletingData] = useState(false);
  const [showDeleteDataDialog, setShowDeleteDataDialog] = useState(false);
  const [confirmationText, setConfirmationText] = useState("");

  useEffect(() => {
    void loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function resolveAvatarPreview(avatarValue: string) {
    if (!avatarValue) {
      setPhotoPreviewUrl("");
      return;
    }

    let storagePath = "";
    if (avatarValue.includes("/profile-avatars/")) {
      storagePath = avatarValue.split("/profile-avatars/")[1] || "";
    } else if (!/^https?:\/\//i.test(avatarValue)) {
      storagePath = avatarValue;
    }

    if (storagePath) {
      const { data: signed } = await supabase.storage
        .from("profile-avatars")
        .createSignedUrl(storagePath, 3600);
      setPhotoPreviewUrl(signed?.signedUrl || "");
    } else if (/^https?:\/\//i.test(avatarValue)) {
      setPhotoPreviewUrl(avatarValue);
    } else {
      setPhotoPreviewUrl("");
    }
  }

  async function loadSettings() {
    setLoading(true);
    setError("");

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setError("Your session has expired. Please login again.");
      setLoading(false);
      router.replace("/login");
      return;
    }

    setUserId(user.id);
    setEmail(user.email || "");
    const providerRaw =
      (user.app_metadata?.provider as string | undefined) || "email";
    setAuthProvider(
      providerRaw.charAt(0).toUpperCase() + providerRaw.slice(1)
    );

    const { data, error: profileLoadError } = await supabase
      .from("profiles")
      .select("full_name, avatar_url, theme")
      .eq("id", user.id)
      .maybeSingle();

    if (profileLoadError) {
      console.error(profileLoadError);
      setError("Could not load your profile.");
      setLoading(false);
      return;
    }

    if (data) {
      setFullName(data.full_name || "");
      const avatarValue = data.avatar_url || "";
      setAvatarUrl(avatarValue);
      await resolveAvatarPreview(avatarValue);

      const savedTheme = data.theme as "light" | "dark" | "system" | null;
      if (savedTheme) setTheme(savedTheme);
    }

    const { data: preferences, error: preferencesError } = await supabase
      .from("notification_preferences")
      .select(
        "email_notifications, deadline_reminders, weekly_summary, push_notifications, in_app_notifications, timezone"
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (preferencesError) {
      console.error("Could not load notification preferences:", preferencesError);
      setError(
        "Could not load notification preferences. Please run the TraceMind notification SQL setup."
      );
    } else if (preferences) {
      setEmailNotifications(preferences.email_notifications ?? true);
      setDeadlineReminders(preferences.deadline_reminders ?? true);
      setWeeklySummary(preferences.weekly_summary ?? false);
      setPushNotifications(preferences.push_notifications ?? true);
      setInAppNotifications(preferences.in_app_notifications ?? true);
      setNotificationTimezone(preferences.timezone || "Asia/Kolkata");
    }

    if (!pushSupported()) {
      setPushStatus("Browser unsupported");
    } else {
      const permission = Notification.permission;
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      setPushStatus(
        permission === "denied"
          ? "Permission denied in browser settings"
          : subscription
          ? "Subscribed on this device"
          : permission === "granted"
          ? "Permission granted; not subscribed"
          : "Permission not requested"
      );
    }

    setLoading(false);
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Your profile photo must be smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    setError("");
    setMessage("");
    setSelectedPhoto(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  }

  async function saveProfile() {
    if (!userId) return;

    setSaving(true);
    setMessage("");
    setError("");

    try {
      let nextAvatarUrl: string | null = avatarUrl.trim() || null;

      if (selectedPhoto) {
        const extensionByType: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
        };
        const extension = extensionByType[selectedPhoto.type];

        if (!extension) {
          setError("Choose a JPG, PNG, or WebP image.");
          return;
        }

        const storagePath = `${userId}/${Date.now()}.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from("profile-avatars")
          .upload(storagePath, selectedPhoto, {
            cacheControl: "3600",
            upsert: false,
            contentType: selectedPhoto.type,
          });

        if (uploadError) {
          throw uploadError;
        }

        nextAvatarUrl = storagePath;
      }

      const { error: profileError } = await supabase
        .from("profiles")
        .upsert(
          {
            id: userId,
            full_name: fullName.trim(),
            avatar_url: nextAvatarUrl,
            theme,
          },
          { onConflict: "id" }
        );

      if (profileError) {
        throw profileError;
      }

      setAvatarUrl(nextAvatarUrl || "");
      setSelectedPhoto(null);
      await resolveAvatarPreview(nextAvatarUrl || "");

      if (photoInputRef.current) {
        photoInputRef.current.value = "";
      }

      window.dispatchEvent(new CustomEvent("tracemind-profile-updated"));
      window.dispatchEvent(
        new CustomEvent("tracemind-theme-updated", { detail: theme })
      );
      setMessage("Profile updated successfully.");
    } catch (err) {
      console.error("Could not save profile:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Could not save your profile. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveNotificationPreferences() {
    if (!userId) return;

    setSavingNotifications(true);
    setMessage("");
    setError("");

    const trimmedZone = notificationTimezone.trim() || "Asia/Kolkata";
    try {
      new Intl.DateTimeFormat("en", { timeZone: trimmedZone });
    } catch {
      setError(
        "Enter a valid IANA timezone, such as Asia/Kolkata or America/New_York."
      );
      setSavingNotifications(false);
      return;
    }

    const { error: prefsSaveError } = await supabase
      .from("notification_preferences")
      .upsert(
        {
          user_id: userId,
          email_notifications: emailNotifications,
          deadline_reminders: deadlineReminders,
          weekly_summary: weeklySummary,
          push_notifications: pushNotifications,
          in_app_notifications: inAppNotifications,
          timezone: trimmedZone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

    if (prefsSaveError) {
      console.error("Could not save notification preferences:", prefsSaveError);
      setError(
        prefsSaveError.message.includes("notification_preferences")
          ? "Notification settings are not configured yet. Run the SQL setup provided for TraceMind notifications."
          : prefsSaveError.message
      );
      setSavingNotifications(false);
      return;
    }

    setNotificationTimezone(trimmedZone);
    setMessage("Notification & reminder preferences saved successfully.");
    setSavingNotifications(false);
  }

  async function enablePush() {
    setPushBusy(true);
    setError("");
    setMessage("");
    try {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) {
        throw new Error(
          "Push service unavailable: VAPID public key is not configured."
        );
      }
      await subscribeToPush(key);
      setPushStatus("Subscribed on this device");
      setPushNotifications(true);
      setMessage(
        "Push notifications are enabled on this device. Save notification settings to keep this preference."
      );
    } catch (err) {
      setPushStatus(
        err instanceof Error ? err.message : "Push service unavailable"
      );
      setError(
        err instanceof Error
          ? err.message
          : "Could not enable push notifications."
      );
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    setError("");
    try {
      await unsubscribeFromPush();
      setPushStatus("Push subscription removed");
      setPushNotifications(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not disable push notifications."
      );
    } finally {
      setPushBusy(false);
    }
  }

  async function sendTestPush() {
    setPushBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 410) {
          setPushStatus("Subscription expired");
          setPushNotifications(false);
        }
        if (response.status === 409) {
          setPushStatus("Permission granted; not subscribed");
          setPushNotifications(false);
        }
        if (response.status === 503) setPushStatus("Push service unavailable");
        throw new Error(result.error || "Push service unavailable.");
      }
      setMessage("Test push sent. Delivery depends on the browser push service.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Push service unavailable."
      );
    } finally {
      setPushBusy(false);
    }
  }

  async function selectTheme(option: "light" | "dark" | "system") {
    setTheme(option);
    setError("");
    localStorage.setItem("tracemind-theme", option);
    const resolved =
      option === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : option;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = option;
    window.dispatchEvent(
      new CustomEvent("tracemind-theme-updated", { detail: option })
    );

    if (userId) {
      const { error: themeError } = await supabase
        .from("profiles")
        .upsert({ id: userId, theme: option }, { onConflict: "id" });
      if (themeError) {
        console.error("Could not persist theme preference:", themeError);
        setError(
          "Theme changed for this session, but could not be saved to your profile."
        );
      }
    }
  }

  async function changePassword() {
    if (!email) return;

    setMessage("");
    setError("");

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email,
      {
        redirectTo: `${window.location.origin}/reset-password`,
      }
    );

    if (resetError) {
      setError(resetError.message);
      return;
    }

    setMessage("Password reset link sent to your email.");
  }

  async function logout() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  async function deleteAccount() {
    const confirmed = window.confirm(
      "Delete your TraceMind account permanently?\n\nYour memories, reminders, uploaded files, profile, and authentication account will be deleted. This cannot be undone."
    );

    if (!confirmed) return;

    const finalConfirmation = window.confirm(
      "FINAL CONFIRMATION\n\nPress OK only if you are absolutely sure."
    );

    if (!finalConfirmation) return;

    setSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        credentials: "include",
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Account deletion failed.");
      }

      await supabase.auth.signOut();
      window.location.replace("/login?deleted=true");
    } catch (err) {
      console.error("Delete account error:", err);
      setError(
        err instanceof Error ? err.message : "Could not delete your account."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteAllData() {
    if (confirmationText.trim() !== "DELETE ALL MY DATA") {
      setError('Type "DELETE ALL MY DATA" exactly to confirm.');
      return;
    }

    setDeletingData(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/data/delete-all", {
        method: "POST",
        credentials: "include",
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Data deletion failed.");
      }

      setMessage(
        "All your TraceMind data has been deleted. Your account login credentials remain intact. You can sign in again to start fresh."
      );
      setShowDeleteDataDialog(false);
      setConfirmationText("");
    } catch (err) {
      console.error("Delete all data error:", err);
      setError(
        err instanceof Error ? err.message : "Could not delete your data."
      );
    } finally {
      setDeletingData(false);
    }
  }

  if (loading) {
    return (
      <main className={styles.page}>
        <div className={styles.loadingState} aria-live="polite">
          <div className={styles.spinner} />
          <p>Loading settings...</p>
        </div>
      </main>
    );
  }

  const displayedAvatar =
    photoPreviewUrl || (/^https?:\/\//i.test(avatarUrl) ? avatarUrl : "");
  const avatarInitial = (fullName || email || "T").charAt(0).toUpperCase();

  return (
    <main className={styles.page}>
      {/* HEADER */}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.headerCopy}>
            <div className={styles.eyebrowRow}>
              <p className={styles.eyebrow}>ACCOUNT</p>
              <div className={styles.statusBadge}>
                <span className={styles.statusDot} />
                <span>{saving || savingNotifications ? "Saving" : "Workspace ready"}</span>
              </div>
            </div>

            <h1 className={styles.title}>Settings</h1>
            <p className={styles.subtitle}>
              Manage your profile, security, notifications, reminder schedule,
              appearance, and privacy controls.
            </p>
          </div>
        </div>
      </header>

      {/* FEEDBACK BANNERS */}
      {message && (
        <div className={styles.successBox} role="status">
          <span className={styles.bannerGlyph} aria-hidden="true">
            <CheckIcon />
          </span>
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className={styles.errorBox} role="alert">
          <span className={styles.bannerGlyph} aria-hidden="true">
            <AlertIcon />
          </span>
          <span>{error}</span>
        </div>
      )}

      <div className={styles.settingsGrid}>
        {/* 1. PROFILE – PURPLE */}
        <section
          className={`${styles.sectionCard} ${styles.profileSectionCard}`}
          aria-label="Profile settings"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.tonePurpleIcon}`}
                aria-hidden="true"
              >
                <UserIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Profile</h2>
                <p className={styles.sectionSub}>
                  Your personal identity, avatar, and workspace contact details.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.tonePurplePill}`}>
              Profile
            </span>
          </div>

          <div className={styles.profileLayout}>
            <div className={styles.profileLeft}>
              <div
                className={`${styles.profileHeroTile} ${styles.tonePurpleSurface}`}
              >
                <div className={styles.avatar}>
                  {displayedAvatar ? (
                    <img src={displayedAvatar} alt="Profile picture" />
                  ) : (
                    <span>{avatarInitial}</span>
                  )}
                </div>

                <div className={styles.profileIdentityCopy}>
                  <strong>{fullName || "TraceMind User"}</strong>
                  <span>{email}</span>

                  <div className={styles.profileAvatarButtons}>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoChange}
                      style={{ display: "none" }}
                    />
                    <button
                      type="button"
                      className={styles.uploadPhotoButton}
                      onClick={() => photoInputRef.current?.click()}
                    >
                      Update avatar
                    </button>
                    {displayedAvatar && (
                      <button
                        type="button"
                        className={styles.removePhotoButton}
                        onClick={() => {
                          setSelectedPhoto(null);
                          setPhotoPreviewUrl("");
                          setAvatarUrl("");
                          if (photoInputRef.current) {
                            photoInputRef.current.value = "";
                          }
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div
                className={`${styles.actionCard} ${styles.tonePurpleSurface}`}
              >
                <div className={styles.actionLeft}>
                  <span
                    className={`${styles.actionIcon} ${styles.tonePurpleIcon}`}
                    aria-hidden="true"
                  >
                    <ImageIcon />
                  </span>
                  <div className={styles.actionCopy}>
                    <strong>Profile picture guidelines</strong>
                    <span>JPG, PNG, or WebP up to 5 MB. Private per-user storage.</span>
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.profileRight}>
              <div className={styles.fieldGrid}>
                <div className={styles.field}>
                  <label htmlFor="tm-settings-fullname">Full name</label>
                  <input
                    id="tm-settings-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                  />
                </div>

                <div className={styles.field}>
                  <label htmlFor="tm-settings-email">Email address</label>
                  <input id="tm-settings-email" type="email" value={email} disabled />
                  <span className={styles.fieldHint}>
                    Managed by your authentication provider ({authProvider}).
                  </span>
                </div>
              </div>
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Changes apply across your Home, Sidebar, and workspace profile.
            </span>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void saveProfile()}
              disabled={saving}
            >
              {saving ? "Saving..." : "Save profile"}
            </button>
          </footer>
        </section>

        {/* 2. NOTIFICATIONS – ORANGE */}
        <section
          className={styles.sectionCard}
          aria-label="Notification settings"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.toneOrangeIcon}`}
                aria-hidden="true"
              >
                <BellIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Notifications</h2>
                <p className={styles.sectionSub}>
                  Control in-app, email, and device push alerts.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.toneOrangePill}`}>
              Notifications
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div className={`${styles.actionCard} ${styles.toneOrangeSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneOrangeIcon}`}
                  aria-hidden="true"
                >
                  <BellIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>In-app notifications</strong>
                  <span>Show reminders and updates in the notification bell.</span>
                </div>
              </div>
              <Toggle
                checked={inAppNotifications}
                onChange={setInAppNotifications}
                label="In-app notifications"
              />
            </div>

            <div className={`${styles.actionCard} ${styles.toneOrangeSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneOrangeIcon}`}
                  aria-hidden="true"
                >
                  <MailIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Email notifications</strong>
                  <span>Receive important deadline updates by email.</span>
                </div>
              </div>
              <Toggle
                checked={emailNotifications}
                onChange={setEmailNotifications}
                label="Email notifications"
              />
            </div>

            <div className={`${styles.actionCard} ${styles.toneOrangeSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneOrangeIcon}`}
                  aria-hidden="true"
                >
                  <DeviceIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Push notifications</strong>
                  <span>{pushStatus}</span>
                </div>
              </div>
              <Toggle
                checked={pushNotifications}
                onChange={(enabled) =>
                  enabled ? void enablePush() : void disablePush()
                }
                label="Push notifications"
              />
            </div>

            <div className={`${styles.actionCard} ${styles.toneOrangeSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneOrangeIcon}`}
                  aria-hidden="true"
                >
                  <SendIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Test push notification</strong>
                  <span>Verify delivery to this subscribed device.</span>
                </div>
              </div>
              <button
                type="button"
                className={styles.cardActionBtn}
                onClick={() => void sendTestPush()}
                disabled={
                  pushBusy || !pushStatus.startsWith("Subscribed on this device")
                }
              >
                {pushBusy ? "Sending..." : "Send test"}
              </button>
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Save notification preferences to persist channel toggles.
            </span>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void saveNotificationPreferences()}
              disabled={savingNotifications || loading}
            >
              {savingNotifications ? "Saving..." : "Save notifications"}
            </button>
          </footer>
        </section>

        {/* 3. REMINDER PREFERENCES – PINK */}
        <section
          className={styles.sectionCard}
          aria-label="Reminder preferences"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.tonePinkIcon}`}
                aria-hidden="true"
              >
                <ClockIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Reminder Preferences</h2>
                <p className={styles.sectionSub}>
                  Configure your schedule checkpoints and regional timezone.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.tonePinkPill}`}>
              Reminders
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div
              className={`${styles.actionCard} ${styles.actionCardStacked} ${styles.tonePinkSurface}`}
            >
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.tonePinkIcon}`}
                  aria-hidden="true"
                >
                  <ClockIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Reminder schedule</strong>
                  <span>
                    Automatic checkpoints generated for memories with deadlines.
                  </span>
                </div>
              </div>
              <div className={styles.scheduleChips}>
                <span className={styles.scheduleChip}>5 days before</span>
                <span className={styles.scheduleChip}>24 hours before</span>
                <span className={styles.scheduleChip}>7 hours before</span>
                <span className={styles.scheduleChip}>1 hour before</span>
                <span className={styles.scheduleChip}>At deadline</span>
              </div>
            </div>

            <div
              className={`${styles.actionCard} ${styles.actionCardStacked} ${styles.tonePinkSurface}`}
            >
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.tonePinkIcon}`}
                  aria-hidden="true"
                >
                  <GlobeIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Timezone</strong>
                  <span>
                    Used for AI deadline extraction, reminders, and email times.
                  </span>
                </div>
              </div>
              <input
                type="text"
                list="tracemind-timezones"
                className={styles.timezoneInput}
                value={notificationTimezone}
                onChange={(event) =>
                  setNotificationTimezone(event.target.value)
                }
                aria-label="Reminder timezone"
                placeholder="Asia/Kolkata"
              />
              <datalist id="tracemind-timezones">
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </div>

            <div className={`${styles.actionCard} ${styles.tonePinkSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.tonePinkIcon}`}
                  aria-hidden="true"
                >
                  <CalendarIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Deadline notifications</strong>
                  <span>
                    Send reminders when saved memory deadlines approach.
                  </span>
                </div>
              </div>
              <Toggle
                checked={deadlineReminders}
                onChange={setDeadlineReminders}
                label="Deadline notifications"
              />
            </div>

            <div className={`${styles.actionCard} ${styles.tonePinkSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.tonePinkIcon}`}
                  aria-hidden="true"
                >
                  <SparkIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Weekly summary</strong>
                  <span>
                    Receive a weekly digest of saved memories and upcoming dates.
                  </span>
                </div>
              </div>
              <Toggle
                checked={weeklySummary}
                onChange={setWeeklySummary}
                label="Weekly summary"
              />
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Active timezone: {notificationTimezone || "Asia/Kolkata"}
            </span>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void saveNotificationPreferences()}
              disabled={savingNotifications || loading}
            >
              {savingNotifications ? "Saving..." : "Save reminder settings"}
            </button>
          </footer>
        </section>

        {/* 4. APPEARANCE – INDIGO */}
        <section
          className={styles.sectionCard}
          aria-label="Appearance settings"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.toneIndigoIcon}`}
                aria-hidden="true"
              >
                <SunIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Appearance</h2>
                <p className={styles.sectionSub}>
                  Choose how TraceMind looks on this device and across sessions.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.toneIndigoPill}`}>
              Appearance
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div
              className={styles.appearanceCardsGrid}
              role="radiogroup"
              aria-label="Theme preference"
            >
              {(
                [
                  {
                    id: "light",
                    label: "Light",
                    desc: "Bright and crisp surfaces",
                  },
                  {
                    id: "dark",
                    label: "Dark",
                    desc: "Deep navy and calm contrast",
                  },
                  {
                    id: "system",
                    label: "System",
                    desc: "Match your OS preference",
                  },
                ] as const
              ).map((option) => {
                const isActive = theme === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    className={`${styles.appearanceCard} ${
                      styles.toneIndigoSurface
                    } ${isActive ? styles.toneIndigoSurfaceActive : ""}`}
                    onClick={() => void selectTheme(option.id)}
                  >
                    <div className={styles.appearanceCardTop}>
                      <span
                        className={`${styles.actionIcon} ${styles.toneIndigoIcon}`}
                        aria-hidden="true"
                      >
                        {option.id === "light" ? (
                          <SunIcon />
                        ) : option.id === "dark" ? (
                          <MoonIcon />
                        ) : (
                          <MonitorIcon />
                        )}
                      </span>
                      {isActive && (
                        <span className={styles.appearanceActivePill}>
                          Active
                        </span>
                      )}
                    </div>
                    <div className={styles.actionCopy}>
                      <strong>{option.label} Theme</strong>
                      <span>{option.desc}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Theme updates immediately and syncs to your profile.
            </span>
          </footer>
        </section>

        {/* 5. SECURITY – BLUE */}
        <section
          className={styles.sectionCard}
          aria-label="Security settings"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.toneBlueIcon}`}
                aria-hidden="true"
              >
                <LockIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Security</h2>
                <p className={styles.sectionSub}>
                  Manage password resets and account protection.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.toneBluePill}`}>
              Security
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div className={`${styles.actionCard} ${styles.toneBlueSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneBlueIcon}`}
                  aria-hidden="true"
                >
                  <KeyIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Change or reset password</strong>
                  <span>
                    Send a secure password reset link to {email || "your email"}.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={styles.resetPasswordButton}
                onClick={() => void changePassword()}
              >
                Reset password
              </button>
            </div>

            <div className={`${styles.actionCard} ${styles.toneBlueSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneBlueIcon}`}
                  aria-hidden="true"
                >
                  <ShieldIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Account security</strong>
                  <span>
                    Protected via Supabase Auth ({authProvider} sign-in).
                  </span>
                </div>
              </div>
              <span className={styles.verifiedPill}>✓ Active</span>
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              All requests are authenticated per user via Row Level Security.
            </span>
          </footer>
        </section>

        {/* 6. PRIVACY & DATA – TEAL */}
        <section
          className={styles.sectionCard}
          aria-label="Privacy and data settings"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.toneTealIcon}`}
                aria-hidden="true"
              >
                <ShieldIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Privacy &amp; Data</h2>
                <p className={styles.sectionSub}>
                  Review policies and how your stored data is handled.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.toneTealPill}`}>
              Privacy
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div className={styles.actionCardsGrid}>
              <Link
                href="/privacy"
                className={`${styles.actionCardLink} ${styles.toneTealSurface}`}
              >
                <div className={styles.actionLeft}>
                  <span
                    className={`${styles.actionIcon} ${styles.toneTealIcon}`}
                    aria-hidden="true"
                  >
                    <DocumentIcon />
                  </span>
                  <div className={styles.actionCopy}>
                    <strong>Privacy Policy</strong>
                    <span>How your data stays private</span>
                  </div>
                </div>
                <span className={styles.arrowGlyph} aria-hidden="true">
                  ↗
                </span>
              </Link>

              <Link
                href="/terms"
                className={`${styles.actionCardLink} ${styles.toneTealSurface}`}
              >
                <div className={styles.actionLeft}>
                  <span
                    className={`${styles.actionIcon} ${styles.toneTealIcon}`}
                    aria-hidden="true"
                  >
                    <DocumentIcon />
                  </span>
                  <div className={styles.actionCopy}>
                    <strong>Terms &amp; Conditions</strong>
                    <span>Workspace usage terms</span>
                  </div>
                </div>
                <span className={styles.arrowGlyph} aria-hidden="true">
                  ↗
                </span>
              </Link>
            </div>

            <div className={styles.actionCardsStack}>
              <div className={`${styles.actionCard} ${styles.toneTealSurface}`}>
                <div className={styles.actionLeft}>
                  <span
                    className={`${styles.actionIcon} ${styles.toneTealIcon}`}
                    aria-hidden="true"
                  >
                    <DatabaseIcon />
                  </span>
                  <div className={styles.actionCopy}>
                    <strong>Saved memories &amp; uploaded files</strong>
                    <span>
                      Private to your account only · Private storage buckets
                    </span>
                  </div>
                </div>
              </div>

              <div className={`${styles.actionCard} ${styles.toneTealSurface}`}>
                <div className={styles.actionLeft}>
                  <span
                    className={`${styles.actionIcon} ${styles.toneTealIcon}`}
                    aria-hidden="true"
                  >
                    <SparkIcon />
                  </span>
                  <div className={styles.actionCopy}>
                    <strong>AI processing</strong>
                    <span>Only runs when you request analysis or assistance</span>
                  </div>
                </div>
              </div>
            </div>

            <div
              className={`${styles.actionCard} ${styles.toneRedSurface} ${styles.actionCardStacked}`}
            >
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneRedIcon}`}
                  aria-hidden="true"
                >
                  <TrashIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Delete all my data</strong>
                  <span>
                    Erase memories, events, tasks, opportunities, achievements,
                    reminders, and uploaded files. Your login account is
                    preserved.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => {
                  setConfirmationText("");
                  setError("");
                  setShowDeleteDataDialog(true);
                }}
                disabled={deletingData}
              >
                {deletingData ? "Deleting..." : "Delete all data"}
              </button>
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Your memories remain isolated to your authenticated account.
            </span>
          </footer>
        </section>

        {/* 7. ACCOUNT MANAGEMENT (SIGN OUT – BLUE, DELETE ACCOUNT – RED) */}
        <section
          className={styles.sectionCard}
          aria-label="Account management"
        >
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeadingLeft}>
              <div
                className={`${styles.sectionIcon} ${styles.toneBlueIcon}`}
                aria-hidden="true"
              >
                <LogoutIcon />
              </div>
              <div className={styles.sectionHeadingCopy}>
                <h2 className={styles.sectionTitle}>Account Management</h2>
                <p className={styles.sectionSub}>
                  Sign out of this device or permanently delete your account.
                </p>
              </div>
            </div>
            <span className={`${styles.sectionPill} ${styles.toneBluePill}`}>
              Account
            </span>
          </div>

          <div className={styles.sectionBody}>
            <div className={`${styles.actionCard} ${styles.toneBlueSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneBlueIcon}`}
                  aria-hidden="true"
                >
                  <LogoutIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Sign out</strong>
                  <span>End your current TraceMind session on this browser.</span>
                </div>
              </div>
              <button
                type="button"
                className={styles.signOutButton}
                onClick={() => void logout()}
              >
                Sign out
              </button>
            </div>

            <div className={`${styles.actionCard} ${styles.toneRedSurface}`}>
              <div className={styles.actionLeft}>
                <span
                  className={`${styles.actionIcon} ${styles.toneRedIcon}`}
                  aria-hidden="true"
                >
                  <TrashIcon />
                </span>
                <div className={styles.actionCopy}>
                  <strong>Delete account</strong>
                  <span>
                    Permanently remove your TraceMind account, files, and saved
                    data.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => void deleteAccount()}
                disabled={saving}
              >
                {saving ? "Deleting..." : "Delete account"}
              </button>
            </div>
          </div>

          <footer className={styles.sectionFooter}>
            <span className={styles.footerNote}>
              Account deletion requires two confirmations and cannot be undone.
            </span>
          </footer>
        </section>
      </div>

      {showDeleteDataDialog && (
        <div className={styles.dialogBackdrop} onClick={() => setShowDeleteDataDialog(false)}>
          <div
            className={styles.dialog}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.dialogHeader}>
              <h2 className={styles.dialogTitle}>Delete All My Data</h2>
              <button
                type="button"
                className={styles.dialogCloseButton}
                onClick={() => setShowDeleteDataDialog(false)}
                aria-label="Close dialog"
              >
                ✕
              </button>
            </div>

            <div className={styles.dialogBody}>
              <p className={styles.dialogWarning}>
                This will permanently erase all your TraceMind workspace data:
              </p>
              <ul className={styles.dialogList}>
                <li>Saved memories and summaries</li>
                <li>Calendar events</li>
                <li>Action items and tasks</li>
                <li>Opportunities</li>
                <li>Achievements</li>
                <li>Reminders</li>
                <li>Uploaded files and attachments</li>
                <li>Notification preferences</li>
                <li>Profile information</li>
              </ul>
              <p className={styles.dialogPreserved}>
                <strong>Your account login credentials are preserved.</strong>
                You can sign in again to start with a clean workspace.
              </p>
              <p className={styles.dialogHint}>
                To confirm, type <strong>"DELETE ALL MY DATA"</strong> exactly below.
              </p>

              <div className={styles.dialogInputGroup}>
                <label htmlFor="tm-delete-data-confirm">Confirmation</label>
                <input
                  id="tm-delete-data-confirm"
                  type="text"
                  value={confirmationText}
                  onChange={(e) => {
                    setConfirmationText(e.target.value);
                    setError("");
                  }}
                  placeholder="DELETE ALL MY DATA"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="characters"
                  className={styles.dialogInput}
                />
              </div>

              {error && (
                <p className={styles.dialogError}>{error}</p>
              )}
            </div>

            <div className={styles.dialogFooter}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setShowDeleteDataDialog(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => void deleteAllData()}
                disabled={
                  deletingData ||
                  confirmationText.trim() !== "DELETE ALL MY DATA"
                }
              >
                {deletingData ? "Deleting..." : "Delete all my data"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

/* =========================
   CONTROLS & ICONS
========================= */

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${checked ? "Disable" : "Enable"} ${label}`}
      onClick={() => onChange(!checked)}
      className={`${styles.toggleSwitch} ${
        checked ? styles.toggleSwitchOn : ""
      }`}
    >
      <span className={styles.toggleThumb} />
    </button>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 7v6" />
      <path d="M12 17h.01" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 21a8 8 0 0 0-16 0" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 16-5-5L6 20" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function DeviceIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="3" width="12" height="18" rx="2.5" />
      <path d="M11 17h2" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m22 2-7 20-4-9-9-4 20-7Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
      <path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 14.3 9.7 21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 15a8 8 0 1 1-11-11 6.5 6.5 0 0 0 11 11Z" />
    </svg>
  );
}

function MonitorIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9M17 6l3 3" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function DocumentIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

function DatabaseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H3" />
      <path d="M21 3v18" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </svg>
  );
}
