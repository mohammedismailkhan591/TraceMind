"use client";

import "./settings.css";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase";
import { pushSupported, subscribeToPush, unsubscribeFromPush } from "../../lib/push/client";

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);

  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");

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
  const [notificationTimezone, setNotificationTimezone] = useState("Asia/Kolkata");
  const [pushStatus, setPushStatus] = useState("Checking browser support…");
  const [pushBusy, setPushBusy] = useState(false);
  const [testKind, setTestKind] = useState("5_days");
  const [testChannel, setTestChannel] = useState("enabled");
  const [testBusy, setTestBusy] = useState(false);
  const [testResults, setTestResults] = useState<Record<string, { status: string; error?: string }> | null>(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    loadSettings();
  }, []);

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

    const { data, error } = await supabase
      .from("profiles")
      .select("full_name, avatar_url, theme")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      console.error(error);
      setError("Could not load your profile.");
      setLoading(false);
      return;
    }

    if (data) {
      setFullName(data.full_name || "");
      const avatarValue = data.avatar_url || "";
      setAvatarUrl(avatarValue);

      let storagePath = "";
      if (avatarValue.includes("/profile-avatars/")) {
        storagePath = avatarValue.split("/profile-avatars/")[1] || "";
      } else if (avatarValue && !/^https?:\/\//i.test(avatarValue)) {
        storagePath = avatarValue;
      }

      if (storagePath) {
        const { data: signed } = await supabase.storage
          .from("profile-avatars")
          .createSignedUrl(storagePath, 3600);
        setPhotoPreviewUrl(signed?.signedUrl || "");
      } else if (/^https?:\/\//i.test(avatarValue)) {
        setPhotoPreviewUrl(avatarValue);
      }

      const savedTheme = data.theme as "light" | "dark" | "system" | null;
      if (savedTheme) setTheme(savedTheme);
    }

    const {
      data: preferences,
      error: preferencesError,
    } = await supabase
      .from("notification_preferences")
      .select("email_notifications, deadline_reminders, weekly_summary, push_notifications, in_app_notifications, timezone")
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

    if (!pushSupported()) setPushStatus("Browser unsupported");
    else {
      const permission = Notification.permission;
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      setPushStatus(permission === "denied" ? "Permission denied in browser settings" : subscription ? "Subscribed on this device" : permission === "granted" ? "Permission granted; not subscribed" : "Permission not requested");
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
      .upsert({
        id: userId,
        full_name: fullName.trim(),
        avatar_url: nextAvatarUrl,
        theme,
      });

    if (profileError) {
      throw profileError;
    }

    setAvatarUrl(nextAvatarUrl || "");
    setSelectedPhoto(null);
    setPhotoPreviewUrl("");

    if (photoInputRef.current) {
      photoInputRef.current.value = "";
    }

    window.dispatchEvent(new CustomEvent("tracemind-profile-updated"));
    window.dispatchEvent(new CustomEvent("tracemind-theme-updated", { detail: theme }));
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

    try { new Intl.DateTimeFormat("en", { timeZone: notificationTimezone }); }
    catch { setError("Enter a valid IANA timezone, such as Asia/Kolkata or America/New_York."); setSavingNotifications(false); return; }

    try { new Intl.DateTimeFormat("en", { timeZone: notificationTimezone }); }
    catch { setError("Enter a valid IANA timezone, such as Asia/Kolkata or America/New_York."); setSavingNotifications(false); return; }

    const { error } = await supabase
      .from("notification_preferences")
      .upsert(
        {
          user_id: userId,
          email_notifications: emailNotifications,
          deadline_reminders: deadlineReminders,
          weekly_summary: weeklySummary,
          push_notifications: pushNotifications,
          in_app_notifications: inAppNotifications,
          timezone: notificationTimezone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

    if (error) {
      console.error("Could not save notification preferences:", error);
      setError(
        error.message.includes("notification_preferences")
          ? "Notification settings are not configured yet. Run the SQL setup provided for TraceMind notifications."
          : error.message
      );
      setSavingNotifications(false);
      return;
    }

    setMessage("Notification preferences saved successfully.");
    setSavingNotifications(false);
  }

  async function enablePush() {
    setPushBusy(true); setError(""); setMessage("");
    try {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) throw new Error("Push service unavailable: VAPID public key is not configured.");
      await subscribeToPush(key);
      setPushStatus("Subscribed on this device"); setPushNotifications(true);
      setMessage("Push notifications are enabled on this device. Save notification settings to keep this preference.");
    } catch (err) { setPushStatus(err instanceof Error ? err.message : "Push service unavailable"); setError(err instanceof Error ? err.message : "Could not enable push notifications."); }
    finally { setPushBusy(false); }
  }

  async function disablePush() {
    setPushBusy(true); setError("");
    try { await unsubscribeFromPush(); setPushStatus("Push subscription removed"); setPushNotifications(false); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not disable push notifications."); }
    finally { setPushBusy(false); }
  }

  async function sendTestPush() {
    setPushBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 410) { setPushStatus("Subscription expired"); setPushNotifications(false); }
        if (response.status === 409) { setPushStatus("Permission granted; not subscribed"); setPushNotifications(false); }
        if (response.status === 503) setPushStatus("Push service unavailable");
        throw new Error(result.error || "Push service unavailable.");
      }
      setMessage("Test push sent. Delivery depends on the browser push service.");
    } catch (err) { setError(err instanceof Error ? err.message : "Push service unavailable."); }
    finally { setPushBusy(false); }
  }

  async function sendNotificationTest() {
    setTestBusy(true); setTestResults(null); setError("");
    try {
      const response = await fetch("/api/notifications/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: testKind, channel: testChannel }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Notification test failed.");
      setTestResults(result.results || {});
    } catch (err) { setError(err instanceof Error ? err.message : "Notification test failed."); }
    finally { setTestBusy(false); }
  }

  async function changePassword() {
    if (!email) return;

    setMessage("");
    setError("");

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });

    if (error) {
      setError(error.message);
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
    } catch (error) {
      console.error("Delete account error:", error);
      setError(
        error instanceof Error ? error.message : "Could not delete your account."
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <>
        <div className="settings-loading">
          <div className="loading-spinner" />
          <p>Loading settings...</p>
        </div>

        <style jsx>{`
          .settings-loading {
            min-height: 70vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 14px;
            color: #64748b;
          }

          .loading-spinner {
            width: 34px;
            height: 34px;
            border: 3px solid #e2e8f0;
            border-top-color: #2563eb;
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
          }

          @keyframes spin {
            to {
              transform: rotate(360deg);
            }
          }
        `}</style>
      </>
    );
  }

  return (
    <>
      <div className="settings-page tm-settings">
        {/* HEADER */}
        <div className="settings-header">
          <div>
            <div className="eyebrow">ACCOUNT</div>
            <h1>Settings</h1>
            <p>Update your name, photo, email, and account details.</p>
          </div>
        </div>

        {/* SUCCESS */}
        {message && (
          <div className="success-message">
            <span>✓</span>
            {message}
          </div>
        )}

        {/* ERROR */}
        {error && (
          <div className="error-message">
            <span>!</span>
            {error}
          </div>
        )}

        <div className="settings-grid">
          {/* PROFILE */}
          <section className="settings-card profile-card profile-accent">
            <div className="card-heading">
              <div className="heading-icon blue">
                <svg viewBox="0 0 24 24">
                  <path d="M20 21a8 8 0 0 0-16 0" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>

              <div>
                <h2>Profile</h2>
                <p>Your personal TraceMind information.</p>
              </div>
            </div>

            <div className="profile-preview">
              <div className="avatar">
                  {(photoPreviewUrl || avatarUrl) ? (
                   <img
                    src={photoPreviewUrl || avatarUrl}
                         alt="Profile"
                        />   
                                   ) : (
                  <span>
                    {fullName
                      ? fullName.charAt(0).toUpperCase()
                      : email.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>

              <div>
                <strong>{fullName || "TraceMind User"}</strong>
                <span>{email}</span>
              </div>
            </div>

            <div className="form-group">
              <label>Full name</label>

              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
              />
            </div>

            <div className="form-group">
              <label>Email address</label>

              <input type="email" value={email} disabled />

              <small>
                Your email is managed by your authentication provider.
              </small>
            </div>

            <div className="form-group profile-photo-group">
  <label>Profile photo</label>

  <input
    ref={photoInputRef}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    onChange={handlePhotoChange}
    style={{ display: "none" }}
  />

  <div className="profile-photo-row">
    <div className="avatar">
      {photoPreviewUrl || avatarUrl ? (
        <img src={photoPreviewUrl || avatarUrl} alt="Profile preview" />
      ) : (
        <span>{fullName ? fullName.charAt(0).toUpperCase() : email.charAt(0).toUpperCase()}</span>
      )}
    </div>

    <div className="photo-actions">
      <button type="button" className="primary-button" onClick={() => photoInputRef.current?.click()}>
        Choose photo
      </button>

      {(photoPreviewUrl || avatarUrl) && (
        <button
          type="button"
          className="remove-photo-button"
          onClick={() => {
            setSelectedPhoto(null);
            setPhotoPreviewUrl("");
            setAvatarUrl("");
            if (photoInputRef.current) photoInputRef.current.value = "";
          }}
        >
          Remove photo
        </button>
      )}
    </div>
  </div>

  <small>JPG, PNG, or WebP. Maximum file size: 5 MB.</small>
</div>

            <button
              className="primary-button"
              onClick={saveProfile}
              disabled={saving}
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </section>

          <div className="settings-column settings-column-right">
          {/* NOTIFICATIONS */}
          <section className="settings-card notifications-card notification-accent">
            <div className="card-heading">
              <div className="heading-icon purple">
                <svg viewBox="0 0 24 24">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                  <path d="M10 21h4" />
                </svg>
              </div>

              <div>
                <h2>Notifications</h2>
                <p>Choose which updates and reminders you receive.</p>
              </div>
            </div>

            <div className="setting-row">
              <div><strong>In-app notifications</strong><span>Show reminders in the notification bell.</span></div>
              <Toggle checked={inAppNotifications} onChange={setInAppNotifications} />
            </div>

            <div className="setting-row timezone-row">
              <div><strong>Reminder timezone</strong><span>Used to display reminder and email times.</span></div>
              <input value={notificationTimezone} onChange={(event) => setNotificationTimezone(event.target.value)} aria-label="Reminder timezone" placeholder="Asia/Kolkata" />
            </div>

            <div className="setting-row">
              <div><strong>Push notifications</strong><span>{pushStatus}</span></div>
              <Toggle checked={pushNotifications} onChange={(enabled) => enabled ? void enablePush() : void disablePush()} />
            </div>
            <div className="setting-row">
              <div><strong>Test push</strong><span>Send a notification to this device.</span></div>
              <button className="secondary-button" onClick={sendTestPush} disabled={pushBusy || !pushStatus.startsWith("Subscribed on this device")}>Send test</button>
            </div>

            <div className="setting-row">
              <div>
                <strong>Email notifications</strong>
                <span>Receive important updates by email.</span>
              </div>

              <Toggle
                checked={emailNotifications}
                onChange={setEmailNotifications}
              />
            </div>

            <div className="setting-row">
              <div>
                <strong>Deadline reminders</strong>
                <span>
                  Get reminders for important deadlines saved in TraceMind.
                </span>
              </div>

              <Toggle
                checked={deadlineReminders}
                onChange={setDeadlineReminders}
              />
            </div>

            <div className="setting-row">
              <div>
                <strong>Weekly summary</strong>
                <span>
                  Receive a summary of your saved memories and activity.
                </span>
              </div>

              <Toggle
                checked={weeklySummary}
                onChange={setWeeklySummary}
              />
            </div>

            <button
              className="primary-button notification-save-button"
              onClick={saveNotificationPreferences}
              disabled={savingNotifications || loading}
            >
              {savingNotifications ? "Saving preferences..." : "Save notification settings"}
            </button>
          </section>

          {/* APPEARANCE */}
          <section className="settings-card appearance-card">
            <div className="card-heading">
              <div className="heading-icon purple">
                <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/></svg>
              </div>
              <div><h2>Appearance</h2><p>Choose how TraceMind looks on this device.</p></div>
            </div>
            <div className="appearance-options" role="radiogroup" aria-label="Theme preference">
              {(["light", "dark", "system"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={theme === option}
                  className={theme === option ? "appearance-option active" : "appearance-option"}
                  onClick={async () => {
                    setTheme(option);
                    localStorage.setItem("tracemind-theme", option);
                    const resolved = option === "system"
                      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
                      : option;
                    document.documentElement.dataset.theme = resolved;
                    document.documentElement.dataset.themePreference = option;
                    window.dispatchEvent(new CustomEvent("tracemind-theme-updated", { detail: option }));

                    if (userId) {
                      const { error: themeError } = await supabase
                        .from("profiles")
                        .upsert({ id: userId, theme: option }, { onConflict: "id" });
                      if (themeError) {
                        console.error("Could not persist theme preference:", themeError);
                        setError("Theme changed for this session, but could not be saved to your profile.");
                      }
                    }
                  }}
                >
                  <strong>{option[0].toUpperCase() + option.slice(1)}</strong>
                  <span>{option === "system" ? "Match your device" : `${option === "light" ? "Bright and clean" : "Deep navy and calm"}`}</span>
                </button>
              ))}
            </div>
          </section>

          {/* SECURITY */}
          <section className="settings-card security-card">
            <div className="card-heading">
              <div className="heading-icon green">
                <svg viewBox="0 0 24 24">
                  <rect x="3" y="11" width="18" height="10" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>

              <div>
                <h2>Security</h2>
                <p>Keep your TraceMind account secure.</p>
              </div>
            </div>

            <div className="security-item">
              <div>
                <strong>Password</strong>
                <span>
                  Send yourself a secure password reset link.
                </span>
              </div>

              <button className="secondary-button" onClick={changePassword}>
                Reset password
              </button>
            </div>

            <div className="security-item">
              <div>
                <strong>Authentication</strong>
                <span>Your account is protected by Supabase Auth.</span>
              </div>

              <span className="verified">
                <span>✓</span> Active
              </span>
            </div>
          </section>

          {/* PRIVACY */}
          <section className="settings-card privacy-card">
            <div className="card-heading">
              <div className="heading-icon orange">
                <svg viewBox="0 0 24 24">
                  <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </div>

              <div>
                <h2>Privacy & data</h2>
                <p>Review how your account data is handled.</p>
              </div>
            </div>

            <div className="privacy-info">
              <div className="privacy-row">
                <span>Saved memories</span>
                <strong>Your account only</strong>
              </div>

              <div className="privacy-row">
                <span>Uploaded files</span>
                <strong>Private storage</strong>
              </div>

              <div className="privacy-row">
                <span>AI processing</span>
                <strong>Only when required</strong>
              </div>
            </div>
          </section>

          {/* ACCOUNT */}
          <section className="settings-card account-card account-accent">
            <div className="card-heading">
              <div className="heading-icon gray">
                <svg viewBox="0 0 24 24">
                  <path d="M10 17l5-5-5-5" />
                  <path d="M15 12H3" />
                  <path d="M21 3v18" />
                </svg>
              </div>

              <div>
                <h2>Account</h2>
                <p>Protect and access your TraceMind account.</p>
              </div>
            </div>

            <button className="logout-button" onClick={logout}>
              Sign out
            </button>

            <div className="danger-zone">
              <div>
                <strong>Delete account</strong>
                <span>
                  Permanently remove your TraceMind account and data.
                </span>
              </div>

              <button className="danger-button" onClick={deleteAccount}>
                Delete account
              </button>
            </div>
          </section>
          </div>
        </div>
      </div>

      <style jsx>{`
        .settings-page {
          width: 100%;
          max-width: 1180px;
          box-sizing: border-box;
          margin: 0 auto;
          padding: 40px 36px 84px;
        }

        .settings-header {
          margin-bottom: 24px;
        }

        .settings-header .eyebrow {
          margin: 0 0 8px;
          color: var(--tm-brand, #5b5ce6);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.14em;
        }

        .settings-header h1 {
          margin: 0;
          color: var(--tm-text-strong, var(--text-primary));
          font-size: clamp(28px, 3.2vw, 36px);
          line-height: 1.1;
          letter-spacing: -0.04em;
        }

        .settings-header p {
          margin: 8px 0 0;
          color: var(--tm-muted, var(--text-secondary));
          font-size: 14px;
          line-height: 1.55;
        }

        .settings-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          align-items: start;
          gap: 22px;
        }

        .settings-card {
          width: 100%;
          min-width: 0;
          box-sizing: border-box;
          border-radius: 16px;
          border-color: var(--tm-border, var(--border-color));
          background: var(--tm-card, var(--card-bg));
          box-shadow: var(--shadow-sm, 0 10px 26px rgba(15,23,42,.06));
          transition: border-color 0.16s ease, box-shadow 0.16s ease;
        }

        .settings-card:hover {
          border-color: rgba(124, 117, 248, 0.28);
        }

        .settings-card.profile-accent { border-top: 3px solid #3978d8; }
        .settings-card.notification-accent { border-top: 3px solid #7357d9; }
        .settings-card.appearance-card { border-top: 3px solid #8b5cf6; }
        .settings-card.security-card { border-top: 3px solid #16a34a; }
        .settings-card.privacy-card { border-top: 3px solid #e49a45; }
        .settings-card.account-accent { border-top: 3px solid #dc6e96; }

        .profile-accent .heading-icon { background: linear-gradient(135deg,#edf5ff,#f4f8ff); color:#3978d8 }
        .notification-accent .heading-icon { background: linear-gradient(135deg,#f3efff,#faf8ff); color:#7357d9 }
        .appearance-card .heading-icon { background: linear-gradient(135deg,#f3efff,#faf8ff); color:#7357d9 }
        .security-card .heading-icon { background: linear-gradient(135deg,#edf8f1,#f6fbf8); color:#16a34a }
        .privacy-card .heading-icon { background: linear-gradient(135deg,#fff4e8,#fffaf4); color:#d68a36 }
        .account-accent .heading-icon { background: linear-gradient(135deg,#fff0f5,#fff8fa); color:#dc6e96 }

        .profile-preview,
        .profile-photo-group,
        .appearance-option,
        .setting-row,
        .security-item,
        .privacy-row,
        .danger-zone {
          border-color: var(--tm-border, var(--border));
        }

        .profile-preview,
        .profile-photo-group {
          background: linear-gradient(135deg,var(--tm-card-soft,#f8fafc),var(--tm-card,#fff));
        }

        .primary-button,
        .notification-save-button {
          border-radius: 11px;
          box-shadow: 0 8px 18px rgba(91,92,230,.16);
        }

        .appearance-option {
          border-radius: 12px;
          background: linear-gradient(135deg,var(--tm-card-soft,#f8fafc),var(--tm-card,#fff));
          transition: transform .16s,border-color .16s,box-shadow .16s;
        }

        .appearance-option:hover { transform: translateY(-2px); border-color: rgba(124,117,248,.38); }
        .appearance-option.active {
          background: linear-gradient(135deg,rgba(124,117,248,.16),rgba(124,117,248,.07));
          border-color: #7357d9;
          box-shadow: 0 8px 18px rgba(115,87,217,.12);
        }

        html[data-theme="dark"] .profile-accent .heading-icon { background:rgba(59,130,246,.16);color:#93b9ff }
        html[data-theme="dark"] .notification-accent .heading-icon,html[data-theme="dark"] .appearance-card .heading-icon { background:rgba(124,117,248,.16);color:#b9b3ff }
        html[data-theme="dark"] .security-card .heading-icon { background:rgba(34,197,94,.16);color:#86efac }
        html[data-theme="dark"] .privacy-card .heading-icon { background:rgba(234,145,54,.16);color:#fdba74 }
        html[data-theme="dark"] .account-accent .heading-icon { background:rgba(244,114,182,.16);color:#f9a8d4 }
        html[data-theme="dark"] .profile-preview,html[data-theme="dark"] .profile-photo-group { background:linear-gradient(135deg,#111827,#151f32) }
        html[data-theme="dark"] .appearance-option { background:linear-gradient(135deg,#111827,#151f32); }
        html[data-theme="dark"] .appearance-option.active { background:linear-gradient(135deg,rgba(124,117,248,.22),rgba(124,117,248,.10));border-color:#958fff }

        .timezone-row {
          grid-template-columns: minmax(0, 1fr) minmax(180px, 220px);
        }

        .timezone-row input {
          width: 100%;
          min-width: 0;
          box-sizing: border-box;
        }

        @media (max-width: 1120px) {
          .settings-grid { grid-template-columns: 1fr; }
          .settings-card { max-width: 760px; margin-inline: auto; }
        }

        .settings-loading {
          min-height: 70vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 14px;
          color: #64748b;
        }

        .loading-spinner {
          width: 34px;
          height: 34px;
          border: 3px solid #e2e8f0;
          border-top-color: #2563eb;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        .card-heading {
          display: flex;
          align-items: flex-start;
          gap: 14px;
          margin-bottom: 24px;
        }

        .card-heading > div:last-child {
          min-width: 0;
          display: grid;
          gap: 5px;
        }

        .heading-icon {
          width: 46px;
          height: 46px;
          flex: 0 0 46px;
          border-radius: 14px;
        }

        .card-heading h2 {
          margin: 0;
          font-size: 18px;
          line-height: 1.25;
        }

        .card-heading p {
          margin: 0;
          font-size: 13px;
          line-height: 1.5;
        }

        .profile-preview {
          display: flex;
          align-items: center;
          gap: 16px;
          min-height: 78px;
          margin-bottom: 20px;
          border: 1px solid var(--border);
          border-radius: 16px;
          padding: 14px;
        }

        .profile-preview > div:last-child {
          min-width: 0;
          display: grid;
          gap: 4px;
        }

        .profile-preview strong,
        .profile-preview span {
          display: block;
          max-width: 100%;
          overflow-wrap: anywhere;
        }

        .profile-preview span { font-size: 12px; }

        .form-group {
          display: grid;
          gap: 9px;
          margin: 0 0 18px;
        }

        .form-group label {
          display: block;
          font-size: 13px;
          line-height: 1.35;
        }

        .form-group input {
          width: 100%;
          height: 48px;
          border: 1px solid var(--border);
          border-radius: 12px;
          padding: 0 14px;
        }

        .form-group small {
          display: block;
          margin-top: 1px;
          font-size: 11.5px;
          line-height: 1.55;
        }

        .profile-photo-group {
          border: 1px solid var(--border);
          border-radius: 16px;
          background: var(--surface-subtle);
          padding: 16px;
        }

        .profile-photo-row {
          display: flex;
          align-items: center;
          gap: 14px;
          margin: 2px 0 10px;
        }

        .photo-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }

        .remove-photo-button {
          min-height: 40px;
          border: 1px solid var(--border);
          border-radius: 10px;
          background: var(--card);
          color: var(--muted-strong);
          padding: 0 12px;
          font-size: 12px;
          font-weight: 700;
        }

        .setting-row,
        .security-item,
        .danger-zone {
          display: grid !important;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          column-gap: 18px;
          row-gap: 8px;
          padding: 14px 0;
        }

        .setting-row > div,
        .security-item > div,
        .danger-zone > div {
          min-width: 0;
          display: grid;
          gap: 6px;
        }

        .setting-row strong,
        .security-item strong,
        .danger-zone strong {
          display: block;
          margin: 0;
          line-height: 1.35;
          white-space: normal;
          overflow-wrap: anywhere;
        }

        .setting-row span,
        .security-item span,
        .danger-zone span {
          display: block;
          margin: 0;
          max-width: 360px;
          line-height: 1.5;
          white-space: normal;
          overflow-wrap: anywhere;
        }

        .setting-row input,
        .setting-row button,
        .security-item button,
        .danger-zone button {
          justify-self: end;
        }

        .setting-row input {
          width: 180px;
          min-width: 180px;
        }

        .appearance-options {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }

        .appearance-option {
          display: grid !important;
          justify-items: center;
          align-content: center;
          gap: 7px !important;
          min-width: 0;
          min-height: 92px;
          padding: 18px 10px;
          text-align: center;
        }

        .appearance-option strong {
          display: block;
          margin-bottom: 5px;
          font-size: 13px;
          line-height: 1.25;
          letter-spacing: -0.01em;
        }

        .appearance-option span {
          display: block;
          margin: 0;
          font-size: 11px;
          line-height: 1.4;
        }

        @media (max-width: 900px) {
          .settings-page { padding: 30px 20px 70px; }
          .settings-grid { grid-template-columns: 1fr; gap: 18px; }
          .settings-card { padding: 22px; }
        }

        @media (max-width: 640px) {
          .settings-page { padding: 24px 14px 58px; }
          .settings-header h1 { font-size: 32px; }
          .settings-header p { line-height: 1.55; }
          .settings-card { padding: 18px; border-radius: 16px; }
          .card-heading { gap: 12px; margin-bottom: 20px; }
          .heading-icon { width: 42px; height: 42px; flex-basis: 42px; }
          .profile-preview { align-items: flex-start; }
          .profile-photo-row { align-items: flex-start; }
          .photo-actions { align-items: flex-start; flex-direction: column; }

          .setting-row,
          .security-item,
          .danger-zone {
            grid-template-columns: 1fr;
            align-items: flex-start;
            gap: 12px;
            min-height: 0;
            padding: 16px 0;
          }

          .setting-row input,
          .setting-row button,
          .security-item button,
          .danger-zone button {
            justify-self: stretch;
            width: 100%;
          }

          .appearance-options { grid-template-columns: 1fr; }
          .appearance-option { min-height: 74px; padding: 28px 14px 12px; text-align: left; }
          .appearance-option::before { left: 14px; transform: none; }
          .privacy-row { gap: 8px; }
          .secondary-button, .danger-button { width: 100%; }
        }

        .settings-column {
          min-width: 0;
          display: grid;
          align-content: start;
          gap: 22px;
        }

        .settings-column-right {
          width: 100%;
        }
      `}</style>
    </>
  );
}
function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "Disable setting" : "Enable setting"}
      onClick={() => onChange(!checked)}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
        width: "48px",
        minWidth: "48px",
        height: "28px",
        padding: "3px",
        border: "2px solid",
        borderColor: checked ? "#2563eb" : "#94a3b8",
        borderRadius: "999px",
        backgroundColor: checked ? "#2563eb" : "#cbd5e1",
        cursor: "pointer",
        boxSizing: "border-box",
        visibility: "visible",
        opacity: 1,
      }}
    >
      <span
        style={{
          display: "block",
          position: "absolute",
          top: "3px",
          left: checked ? "23px" : "3px",
          width: "18px",
          height: "18px",
          borderRadius: "50%",
          backgroundColor: "#ffffff",
          boxShadow: "0 1px 4px rgba(0,0,0,0.2)",
          transition: "left 0.2s ease",
        }}
      />
    </button>
  );
}

