"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import styles from "./AppShell.module.css";
import TraceMindLogo from "./TraceMindLogo";
import { createClient, isSupabaseConfigured } from "../lib/supabase";
import {
  type NotificationItem,
  type NotificationType,
  normalizeNotification,
  calculateUnreadCount,
  deduplicateNotifications,
  normalizeIsRead,
} from "../lib/notifications";
import { checkAndRecoverPushSubscription } from "../lib/push/client";
import { getVapidPublicKey } from "../lib/push/config.js";

export type { NotificationItem, NotificationType };
export { normalizeIsRead, normalizeNotification, calculateUnreadCount };

type AppShellProps = {
  children: ReactNode;
};

type NavItem = {
  name: string;
  href: string;
  icon: () => ReactElement;
};

const navigationGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "WORKSPACE",
    items: [
      { name: "Home", href: "/dashboard", icon: HomeIcon },
      { name: "Search", href: "/search", icon: SearchIcon },
      { name: "Capture", href: "/capture", icon: MemoryIcon },
      { name: "Memories", href: "/memories", icon: MemoryIcon },
    ],
  },
  {
    label: "ORGANIZE",
    items: [
      { name: "Calendar", href: "/calendar", icon: CalendarIcon },
      { name: "Action Items", href: "/action-items", icon: ActionIcon },
      { name: "Opportunities", href: "/opportunities", icon: OpportunityIcon },
    ],
  },
  {
    label: "REFLECT",
    items: [
      { name: "Achievements", href: "/achievements", icon: AchievementIcon },
      { name: "Timeline", href: "/timeline", icon: TimelineIcon },
      { name: "Analytics", href: "/analytics", icon: AnalyticsIcon },
      { name: "Reminders", href: "/reminders", icon: ReminderIcon },
    ],
  },
  {
    label: "ACCOUNT",
    items: [{ name: "Settings", href: "/settings", icon: UserIcon }],
  },
];

export default function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [themePreference, setThemePreference] = useState<"light" | "dark" | "system">("system");

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    "default"
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushRecoveryAttempted, setPushRecoveryAttempted] = useState(false);
  const [showIosInstallBanner, setShowIosInstallBanner] = useState(false);
  const [iosBannerDismissed, setIosBannerDismissed] = useState(false);

  const desktopNotificationRef = useRef<HTMLDivElement>(null);
  const mobileNotificationRef = useRef<HTMLDivElement>(null);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const desktopAppearanceRef = useRef<HTMLDivElement>(null);
  const mobileAppearanceRef = useRef<HTMLDivElement>(null);
  const initialPathnameRef = useRef(pathname);

  useEffect(() => {
    const stored = localStorage.getItem("tracemind-theme");
    if (stored === "light" || stored === "dark" || stored === "system") setThemePreference(stored);
    const syncPreference = (event: Event) => {
      const theme = (event as CustomEvent<"light" | "dark" | "system">).detail;
      if (theme === "light" || theme === "dark" || theme === "system") setThemePreference(theme);
    };
    window.addEventListener("tracemind-theme-updated", syncPreference);
    return () => window.removeEventListener("tracemind-theme-updated", syncPreference);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const dismissed = localStorage.getItem("tracemind-ios-banner-dismissed") === "true";
      setIosBannerDismissed(dismissed);
    } catch {
      // Ignore localStorage access errors
    }
  }, []);

  const unreadCount = calculateUnreadCount(notifications);

  // Keep authentication state synchronized with Supabase.
  useEffect(() => {
    const announceReady = () => {
      document.documentElement.dataset.tracemindReady = "true";
      window.dispatchEvent(new Event("tracemind-app-ready"));
    };

    if (!isSupabaseConfigured()) {
      setSignedIn(false);
      announceReady();
      return;
    }

    const supabase = createClient();
    let active = true;

    const syncAuthState = async () => {
      try {
        const { data } = await supabase.auth.getSession();

        if (!active) return;

        if (data.session) {
          setSignedIn(true);
          return;
        }

        const { data: userData } = await supabase.auth.getUser();

        if (active) {
          setSignedIn(Boolean(userData.user));
        }
      } catch {
        if (active) setSignedIn(false);
      } finally {
        if (active) announceReady();
      }
    };

    void syncAuthState();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setSignedIn(Boolean(session?.user));
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Close menus when the user navigates to another page.
  useLayoutEffect(() => {
    if (pathname !== initialPathnameRef.current) {
      initialPathnameRef.current = pathname;
    }
    setMoreOpen(false);
    setNotificationsOpen(false);
  }, [pathname]);

  // Keep the browser notification permission status up to date.
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }

    setPermission(window.Notification.permission);
  }, []);

  // Recover push subscription when user is signed in and has permission granted.
  useEffect(() => {
    if (signedIn !== true || !isSupabaseConfigured() || pushRecoveryAttempted) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (window.Notification.permission !== "granted") return;

    let active = true;

    const recoverSubscription = async () => {
      try {
        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();
        if (!active || !authData.user) return;

        const userId = authData.user.id;

        // Check user's push notification preference
        const { data: preferences } = await supabase
          .from("notification_preferences")
          .select("push_notifications")
          .eq("user_id", userId)
          .maybeSingle();

        const pushEnabled = preferences?.push_notifications !== false;
        if (!pushEnabled) {
          if (active) setPushRecoveryAttempted(true);
          return;
        }

        // Client code only has the public key (private key/subject are
        // server-only env vars). Skip quietly when push is not configured
        // instead of throwing.
        const publicKey = getVapidPublicKey();
        if (!publicKey) {
          if (active) {
            setPushRecoveryAttempted(true);
            console.info("Push subscription recovery skipped: NEXT_PUBLIC_VAPID_PUBLIC_KEY is not configured.");
          }
          return;
        }
        const result = await checkAndRecoverPushSubscription(publicKey);

        if (active) {
          setPushSubscribed(result.subscribed);
          setPushRecoveryAttempted(true);
          if (!result.subscribed && result.error) {
            console.info("Push subscription recovery skipped:", result.error);
          }
        }
      } catch (err) {
        if (active) {
          setPushRecoveryAttempted(true);
          console.error("Push subscription recovery failed:", err);
        }
      }
    };

    void recoverSubscription();

    return () => {
      active = false;
    };
  }, [signedIn, pushRecoveryAttempted]);

  // Detect iOS and show Home Screen install guidance for push notifications.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (iosBannerDismissed) return;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || (window.navigator as any).standalone === true;
    const isSupportedIOS = isIOS && (navigator as any).serviceWorker && "PushManager" in window;

    if (isSupportedIOS && !isStandalone) {
      // Check if user has push notifications enabled in preferences
      if (signedIn === true && isSupabaseConfigured()) {
        const supabase = createClient();
        supabase.auth.getUser().then(({ data: { user } }) => {
          if (user) {
            supabase
              .from("notification_preferences")
              .select("push_notifications")
              .eq("user_id", user.id)
              .maybeSingle()
              .then(({ data: preferences }) => {
                if (preferences?.push_notifications !== false) {
                  setShowIosInstallBanner(true);
                }
              });
          }
        });
      } else {
        // Show for anonymous users too, they might sign in
        setShowIosInstallBanner(true);
      }
    }
  }, [signedIn, iosBannerDismissed]);

  // Load notifications and listen for new records in Supabase.
  useEffect(() => {
    if (signedIn !== true || !isSupabaseConfigured()) {
      setNotifications([]);
      return;
    }

    const supabase = createClient();

    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const loadNotifications = async () => {
      setNotificationsLoading(true);
      setNotificationsError(false);

      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          if (active) {
            setNotifications([]);
            setNotificationsError(true);
          }
          return;
        }

        const userId = authData.user.id;

        const { data, error } = await supabase
          .from("notifications")
          .select(
            "id, title, message, type, link, is_read, created_at"
          )
          
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(50);
         
        if (error) throw error;

        if (!active) return;

        const normalizedList = (data ?? []).map(normalizeNotification);
        setNotifications(deduplicateNotifications(normalizedList));
         
        channel = supabase
          .channel(`tracemind-notifications-${userId}`)
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "notifications",
              filter: `user_id=eq.${userId}`,
            },
            (payload) => {
              if (!active) return;

              const incoming = normalizeNotification(payload.new);
              if (!incoming.id) return;

              setNotifications((current) => {
                if (current.some((item) => item.id === incoming.id)) {
                  return current.map((item) =>
                    item.id === incoming.id ? incoming : item
                  );
                }

                return [incoming, ...current].slice(0, 50);
              });

              // Show a browser alert when permission has already been granted.
              // This works while the page is open, not when the browser is closed.
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                window.Notification.permission === "granted"
              ) {
                try {
                  const browserNotification = new window.Notification(
                    incoming.title,
                    {
                      body: incoming.message,
                      tag: incoming.id,
                    }
                  );

                  browserNotification.onclick = () => {
                    window.focus();

                    if (incoming.link?.startsWith("/") && !incoming.link.startsWith("//") && !incoming.link.includes("\\")) {
                      router.push(incoming.link as never);
                    }

                    browserNotification.close();
                  };
                } catch (error) {
                  console.error(
                    "Unable to display browser notification:",
                    error
                  );
                }
              }
            }
          )
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "notifications",
              filter: `user_id=eq.${userId}`,
            },
            (payload) => {
              if (!active) return;

              const updated = normalizeNotification(payload.new);
              if (!updated.id) return;

              setNotifications((current) => {
                if (!current.some((item) => item.id === updated.id)) {
                  return current;
                }

                return current.map((item) =>
                  item.id === updated.id ? updated : item
                );
              });
            }
          )
          .subscribe();
      } catch (error) {
        console.error("Unable to load TraceMind notifications:", error);

        if (active) {
          setNotificationsError(true);
        }
      } finally {
        if (active) {
          setNotificationsLoading(false);
        }
      }
    };

    void loadNotifications();

    return () => {
      active = false;

      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [signedIn, router]);

  // Close the notification dropdown when clicking outside it or pressing Escape.
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;

      const insideDesktop =
        desktopNotificationRef.current?.contains(target) ?? false;
      const insideMobile =
        mobileNotificationRef.current?.contains(target) ?? false;
      const insideMore = mobileMoreRef.current?.contains(target) ?? false;
      const insideAppearance =
        (desktopAppearanceRef.current?.contains(target) ?? false) ||
        (mobileAppearanceRef.current?.contains(target) ?? false);

      if (!insideDesktop && !insideMobile) {
        setNotificationsOpen(false);
      }
      if (!insideMore) setMoreOpen(false);
      if (!insideAppearance) setAppearanceOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
        setMoreOpen(false);
        setAppearanceOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const markAsRead = useCallback(
    async (notification: NotificationItem) => {
      if (notification.is_read) return;

      // Update the UI immediately.
      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id ? { ...item, is_read: true } : item
        )
      );

      try {
        const supabase = createClient();

        const { error } = await supabase
          .from("notifications")
          .update({ is_read: true })
          .eq("id", notification.id);

        if (error) throw error;
      } catch (error) {
        console.error("Unable to mark notification as read:", error);

        // Restore the unread state if the update fails.
        setNotifications((current) =>
          current.map((item) =>
            item.id === notification.id
              ? { ...item, is_read: false }
              : item
          )
        );
      }
    },
    []
  );

  const handleNotificationClick = async (
    notification: NotificationItem
  ) => {
    await markAsRead(notification);
    setNotificationsOpen(false);

    if (notification.link?.startsWith("/")) {
      router.push(notification.link as never);
    }
  };

  const handleSignOut = async () => {
    const { error } = await createClient().auth.signOut();
    if (error) {
      console.error("Unable to sign out:", error);
      return;
    }
    setMoreOpen(false);
    router.replace("/login");
  };

  const selectTheme = async (theme: "light" | "dark" | "system") => {
    setThemePreference(theme);
    localStorage.setItem("tracemind-theme", theme);
    const resolved = theme === "system"
      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : theme;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = theme;
    window.dispatchEvent(new CustomEvent("tracemind-theme-updated", { detail: theme }));
    setAppearanceOpen(false);
    if (signedIn !== true) return;
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const { error } = await supabase.from("profiles").upsert({ id: data.user.id, theme }, { onConflict: "id" });
    if (error) console.error("Could not persist theme preference:", error);
  };

  const renderAppearanceControl = (ref: React.RefObject<HTMLDivElement | null>) => (
    <div className={styles.appearanceWrap} ref={ref}>
      <button type="button" className={styles.appearanceButton} aria-label="Appearance" title="Appearance" aria-haspopup="menu" aria-expanded={appearanceOpen} onClick={() => { setNotificationsOpen(false); setAppearanceOpen((open) => !open); }}>
        <AppearanceIcon />
      </button>
      {appearanceOpen && (
        <div className={styles.appearanceMenu} role="menu" aria-label="Appearance">
          <strong>Appearance</strong>
          {(["light", "dark", "system"] as const).map((theme) => (
            <button key={theme} type="button" role="menuitemradio" aria-checked={themePreference === theme} className={themePreference === theme ? styles.appearanceSelected : undefined} onClick={() => void selectTheme(theme)}>
              <span className={styles.appearanceChoice}><ThemeOptionIcon theme={theme} />{theme[0].toUpperCase() + theme.slice(1)}</span>{themePreference === theme && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const markAllAsRead = async () => {
    const unreadNotifications = notifications.filter((item) => !item.is_read);

    if (unreadNotifications.length === 0) return;

    // Optimistically update the UI.
    setNotifications((current) =>
      current.map((item) => ({ ...item, is_read: true }))
    );

    try {
      const supabase = createClient();

      const { data: authData } = await supabase.auth.getUser();

      if (!authData.user) throw new Error("User session not found.");

      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", authData.user.id)
        .eq("is_read", false);

      if (error) throw error;
    } catch (error) {
      console.error("Unable to mark all notifications as read:", error);

      // Restore the previous state if the database update fails.
      const unreadIds = new Set(
        unreadNotifications.map((notification) => notification.id)
      );

      setNotifications((current) =>
        current.map((item) =>
          unreadIds.has(item.id) ? { ...item, is_read: false } : item
        )
      );
    }
  };

  const enableBrowserNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }

    try {
      const result = await window.Notification.requestPermission();
      setPermission(result);
    } catch (error) {
      console.error("Unable to request notification permission:", error);
    }
  };

  const isAuthPage =
    [
      "/login",
      "/signup",
      "/register",
      "/forgot-password",
      "/reset-password",
      "/verify-email",
    ].includes(pathname) || pathname.startsWith("/auth");

  const renderNotificationControl = (
    ref: React.RefObject<HTMLDivElement | null>
  ) => (
    <div className={styles.notificationWrap} ref={ref}>
      <button
        type="button"
        className={`${styles.notificationBell} ${
          notificationsOpen ? styles.notificationBellActive : ""
        }`}
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={notificationsOpen}
        aria-haspopup="dialog"
        onClick={() => {
          setAppearanceOpen(false);
          setNotificationsOpen((open) => !open);
        }}
      >
        <BellIcon />

        {unreadCount > 0 && (
          <span className={styles.notificationBadge}>
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {notificationsOpen && (
        <section
          className={styles.notificationPanel}
          role="dialog"
          aria-label="Your notifications"
        >
          <div className={styles.notificationHeader}>
            <div>
              <h2>Notifications</h2>
              <p>
                {unreadCount > 0
                  ? `${unreadCount} unread ${
                      unreadCount === 1 ? "notification" : "notifications"
                    }`
                  : "You're all caught up"}
              </p>
            </div>

            <button
              type="button"
              className={styles.notificationClose}
              aria-label="Close notifications"
              onClick={() => setNotificationsOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>

          {signedIn !== true ? (
            <div className={styles.notificationEmpty}>
              <BellIcon />
              <strong>Sign in to see notifications</strong>
              <p>Your personal notifications will appear here.</p>
              <Link
                href="/login"
                className={styles.notificationAction}
                onClick={() => setNotificationsOpen(false)}
              >
                Log in
              </Link>
            </div>
          ) : (
            <>
              {unreadCount > 0 && (
                <div className={styles.notificationToolbar}>
                  <button type="button" onClick={() => void markAllAsRead()}>
                    Mark all as read
                  </button>
                </div>
              )}

              {notificationsLoading && notifications.length === 0 ? (
                <div className={styles.notificationStatus}>
                  Loading notifications…
                </div>
              ) : notificationsError && notifications.length === 0 ? (
                <div className={styles.notificationStatus}>
                  <p>We couldn't load your notifications.</p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                  >
                    Try again
                  </button>
                </div>
              ) : notifications.length === 0 ? (
                <div className={styles.notificationEmpty}>
                  <span className={styles.notificationEmptyIcon}>
                    <BellIcon />
                  </span>
                  <strong>No notifications yet</strong>
                  <p>
                    Updates and reminders will appear here when they're
                    created.
                  </p>
                </div>
              ) : (
                <div className={styles.notificationList}>
                  {notifications.map((notification) => (
                    <button
                      key={notification.id}
                      type="button"
                      className={`${styles.notificationItem} ${
                        !notification.is_read
                          ? styles.notificationUnread
                          : ""
                      }`}
                      onClick={() =>
                        void handleNotificationClick(notification)
                      }
                    >
                      <span
                        className={`${styles.notificationTypeIcon} ${
                          styles[`type_${notification.type}`]
                        }`}
                      >
                        {notification.type === "deadline" ? (
                          <ReminderIcon />
                        ) : notification.type === "success" ? (
                          <CheckIcon />
                        ) : notification.type === "warning" ? (
                          <WarningIcon />
                        ) : (
                          <InfoIcon />
                        )}
                      </span>

                      <span className={styles.notificationCopy}>
                        <span className={styles.notificationItemTitle}>
                          {notification.title}
                          {!notification.is_read && (
                            <span className={styles.notificationUnreadDot} />
                          )}
                        </span>

                        <span className={styles.notificationMessage}>
                          {notification.message}
                        </span>

                        <span className={styles.notificationTime}>
                          {formatNotificationDate(notification.created_at)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.notificationFooter}>
                {permission === "default" ? (
                  <button
                    type="button"
                    onClick={() => void enableBrowserNotifications()}
                  >
                    <BellIcon />
                    Enable browser alerts
                  </button>
                ) : permission === "granted" ? (
                  <span>
                    <CheckIcon />
                    Browser alerts enabled
                  </span>
                ) : permission === "denied" ? (
                  <span>Browser alerts are blocked in your browser settings.</span>
                ) : (
                  <span>Browser alerts aren't supported in this browser.</span>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );

  // Load and refresh the authenticated user's profile.
  useEffect(() => {
    if (signedIn !== true || !isSupabaseConfigured()) {
      setProfileName("");
      setProfileAvatar("");
      setProfileEmail("");
      return;
    }

    const supabase = createClient();
    let active = true;

    const loadProfile = async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!active || !auth.user) return;

      setProfileEmail(auth.user.email || "");
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, avatar_url")
        .eq("id", auth.user.id)
        .maybeSingle();

      if (!active) return;
      setProfileName(
        profile?.full_name ||
        auth.user.user_metadata?.full_name ||
        auth.user.user_metadata?.name ||
        ""
      );

      const avatarValue = profile?.avatar_url || "";
      if (!avatarValue) {
        setProfileAvatar("");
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
        if (active) setProfileAvatar(signed?.signedUrl || "");
      } else {
        setProfileAvatar(avatarValue);
      }
    };

    void loadProfile();
    window.addEventListener("tracemind-profile-updated", loadProfile);

    return () => {
      active = false;
      window.removeEventListener("tracemind-profile-updated", loadProfile);
    };
  }, [signedIn]);

  const isPublicLanding = pathname === "/" && signedIn !== true;

  if (isAuthPage || isPublicLanding) return <>{children}</>;

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar} aria-label="Main navigation">
        <Link href="/" className={styles.brand} aria-label="TraceMind home" data-logo-root="true">
          <div className={styles.brandMark} data-logo-part="mark"><TraceMindLogo /></div>
          <div className={styles.brandText}>
            <strong data-logo-part="wordmark"><span className={styles.brandTrace}>Trace</span><span className={styles.brandMind}>Mind</span></strong>
            <span>Your memory workspace</span>
          </div>
        </Link>

        <div className={styles.sidebarVisual} aria-hidden="true">
          <span className={styles.neuralGlow} />
          <span className={styles.neuralRing} />
          <span className={styles.neuralRingInner} />
          <span className={styles.neuralCore} />
          <span className={`${styles.neuralNode} ${styles.nodeA}`} />
          <span className={`${styles.neuralNode} ${styles.nodeB}`} />
          <span className={`${styles.neuralNode} ${styles.nodeC}`} />
          <span className={`${styles.neuralNode} ${styles.nodeD}`} />
          <span className={`${styles.neuralNode} ${styles.nodeE}`} />
        </div>

        <nav className={styles.nav}>
          {navigationGroups.map((group) => (
            <div key={group.label}>
              <div className={styles.navLabel}>{group.label}</div>

              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href as never}
                    className={`${styles.navItem} ${
                      active ? styles.active : ""
                    }`}
                  >
                    <Icon />
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={styles.sidebarBottom}>
          {signedIn === false ? (
            <div className={styles.authActions}>
              <Link href="/login" className={styles.loginButton}>
                Log in
              </Link>
              <Link href="/signup" className={styles.signupButton}>
                Create account
              </Link>
            </div>
          ) : (
            <Link href="/settings" className={styles.profileLink}>
              <div className={styles.profileIcon}>
                {profileAvatar ? (
                  <img src={profileAvatar} alt="" className={styles.profileAvatarImage} />
                ) : (
                  <span>{(profileName || profileEmail || "T").charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className={styles.profileText}>
                <strong>{profileName || "My Workspace"}</strong>
                <span>Personal workspace</span>
              </div>
            </Link>
          )}
        </div>
      </aside>

      {/* Desktop notification controls */}
      <div className={styles.desktopNotificationArea}>
        {renderNotificationControl(desktopNotificationRef)}
        {renderAppearanceControl(desktopAppearanceRef)}
      </div>
      <Link href="/assistant" className={styles.desktopAssistantFloating} aria-label="AI Assistant" title="AI Assistant"><AssistantIcon /></Link>

      <header className={styles.mobileHeader}>
        {pathname === "/" || pathname === "/dashboard" ? (
          <div className={styles.mobileHomeHeader}>
            <Link href="/" className={styles.mobileHomeBrand} aria-label="TraceMind home" data-logo-root="true">
              <span className={styles.mobileHomeBrandMark} data-logo-part="mark" aria-hidden="true"><TraceMindLogo /></span>
              <span className={styles.mobileHomeBrandName} data-logo-part="wordmark"><span>Trace</span><span>Mind</span></span>
            </Link>
            <div className={styles.mobileHeaderActions}>
              <Link href="/assistant" className={styles.mobileAssistantShortcut} aria-label="Open AI Assistant" title="AI Assistant">
                <AssistantIcon />
              </Link>
              {renderNotificationControl(mobileNotificationRef)}
              {renderAppearanceControl(mobileAppearanceRef)}
            </div>
            <Link href={signedIn ? "/settings" : "/"} className={styles.mobileHomeProfile} aria-label="Open profile and settings">
              <span className={styles.mobileHomeAvatar}>
                {profileAvatar ? (
                  <img src={profileAvatar} alt="" className={styles.profileAvatarImage} />
                ) : (
                  (profileName || profileEmail || "T").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
                )}
              </span>
              <span className={styles.mobileHomeProfileCopy}>
                <small>{signedIn ? `Welcome back, ${(profileName || "").split(" ")[0] || "there"}` : "Welcome to TraceMind"}</small>
                <strong>{profileName || (signedIn ? "My Workspace" : "Your memory, found")}</strong>
                <span>Here's your workspace today.</span>
              </span>
            </Link>
          </div>
        ) : (
          <>
            <Link href="/" className={styles.mobileBrand} aria-label="TraceMind home" data-logo-root="true">
              <span className={styles.mobileBrandMark} data-logo-part="mark"><TraceMindLogo /></span>
              <span className={styles.mobileBrandText}>
                <span className={styles.mobileBrandName} data-logo-part="wordmark"><span className={styles.brandTrace}>Trace</span><span className={styles.brandMind}>Mind</span></span>
                <span>Your memory, found.</span>
              </span>
            </Link>
            <div className={styles.mobileHeaderActions}>
              <Link href="/assistant" className={styles.mobileAssistantShortcut} aria-label="Open AI Assistant" title="AI Assistant">
                <AssistantIcon />
              </Link>
              {renderNotificationControl(mobileNotificationRef)}
              {renderAppearanceControl(mobileAppearanceRef)}
              <Link href="/capture" className={styles.mobileQuickCapture} aria-label="Capture new information">
                <CaptureIcon />
                <span>Capture</span>
              </Link>
            </div>
          </>
        )}
      </header>

      {showIosInstallBanner && (
        <div className={styles.iosInstallBanner} role="status" aria-live="polite">
          <div className={styles.iosInstallBannerContent}>
            <span className={styles.iosInstallBannerIcon} aria-hidden="true">📱</span>
            <div className={styles.iosInstallBannerText}>
              <strong>Enable Push Notifications on iOS</strong>
              <p>TraceMind push notifications require adding this app to your Home Screen. Tap the Share button <span className={styles.shareIcon} aria-hidden="true">□↑</span> then <strong>Add to Home Screen</strong>.</p>
            </div>
            <button
              type="button"
              className={styles.iosInstallBannerDismiss}
              aria-label="Dismiss iOS install guidance"
              onClick={() => {
                try {
                  localStorage.setItem("tracemind-ios-banner-dismissed", "true");
                } catch {
                  // Ignore localStorage access errors
                }
                setIosBannerDismissed(true);
                setShowIosInstallBanner(false);
              }}
            >
              <CloseIcon />
            </button>
          </div>
        </div>
      )}

      <main className={styles.content}>{children}</main>

      <nav
        className={styles.mobileNav}
        aria-label="Mobile navigation"
      >
        <Link
          href="/dashboard"
          className={`${styles.mobileNavItem} ${
            pathname === "/" || pathname === "/dashboard" ? styles.mobileNavActive : ""
          }`}
          aria-current={pathname === "/" || pathname === "/dashboard" ? "page" : undefined}
        >
          <HomeIcon />
          <span>Home</span>
        </Link>

        <Link
          href="/search"
          className={`${styles.mobileNavItem} ${
            pathname.startsWith("/search") ? styles.mobileNavActive : ""
          }`}
          aria-current={pathname.startsWith("/search") ? "page" : undefined}
        >
          <SearchIcon />
          <span>Search</span>
        </Link>

        <Link
          href="/capture"
          className={`${styles.mobileCaptureItem} ${
            pathname.startsWith("/capture") ? styles.mobileNavActive : ""
          }`}
          aria-current={pathname.startsWith("/capture") ? "page" : undefined}
        >
          <span className={styles.mobileCaptureIcon}>
            <CaptureIcon />
          </span>
          <span>Capture</span>
        </Link>

        <Link
          href="/memories"
          className={`${styles.mobileNavItem} ${
            pathname.startsWith("/memories") ? styles.mobileNavActive : ""
          }`}
          aria-current={pathname.startsWith("/memories") ? "page" : undefined}
        >
          <MemoryIcon />
          <span>Memories</span>
        </Link>

        <div className={styles.mobileMoreWrap} ref={mobileMoreRef}>
          <button
            type="button"
            className={`${styles.mobileNavItem} ${
              moreOpen || pathname.startsWith("/assistant") ||
              navigationGroups.slice(1).some((group) =>
                group.items.some((item) => pathname.startsWith(item.href))
              )
                ? styles.mobileNavActive
                : ""
            }`}
            aria-expanded={moreOpen}
            aria-controls="mobile-more-navigation"
            aria-haspopup="true"
            onClick={() => setMoreOpen((open) => !open)}
          >
            <MoreIcon />
            <span>More</span>
          </button>

          {moreOpen && (
            <div
              className={styles.mobileMoreMenu}
              id="mobile-more-navigation"
              aria-label="More navigation"
            >
              {navigationGroups.slice(1).map((group) => (
                <section className={styles.mobileMoreGroup} key={group.label}>
                  <h2>{group.label}</h2>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = pathname.startsWith(item.href);

                    return (
                      <Link
                        href={item.href as never}
                        key={item.href}
                        className={active ? styles.mobileMoreActive : undefined}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setMoreOpen(false)}
                      >
                        <Icon />
                        <span>{item.name}</span>
                      </Link>
                    );
                  })}
                  {group.label === "ACCOUNT" && signedIn === true && (
                    <>
                      <button type="button" className={styles.mobileSignOut} onClick={() => void handleSignOut()}>
                        <SignOutIcon />
                        <span>Sign Out</span>
                      </button>
                    </>
                  )}
                  {group.label === "ACCOUNT" && signedIn === false && (
                    <div className={styles.mobileAuthLinks}>
                      <Link href="/login" onClick={() => setMoreOpen(false)}>Log in</Link>
                      <Link href="/signup" onClick={() => setMoreOpen(false)}>Create account</Link>
                    </div>
                  )}
                </section>
              ))}

              <section className={styles.mobileMoreGroup}>
                <h2>AI TOOLS</h2>
                <Link
                  href="/assistant"
                  className={pathname.startsWith("/assistant") ? styles.mobileMoreActive : undefined}
                  aria-current={pathname.startsWith("/assistant") ? "page" : undefined}
                  onClick={() => setMoreOpen(false)}
                >
                  <AssistantIcon />
                  <span>AI Assistant</span>
                </Link>
              </section>

            </div>
          )}
        </div>
      </nav>
    </div>
  );
}

function formatNotificationDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const elapsed = Date.now() - date.getTime();

  if (elapsed < 60_000) return "Just now";
  if (elapsed < 3_600_000) {
    return `${Math.floor(elapsed / 60_000)}m ago`;
  }
  if (elapsed < 86_400_000) {
    return `${Math.floor(elapsed / 3_600_000)}h ago`;
  }
  if (elapsed < 604_800_000) {
    return `${Math.floor(elapsed / 86_400_000)}d ago`;
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year:
      date.getFullYear() !== new Date().getFullYear()
        ? "numeric"
        : undefined,
  });
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 10.5 12 3.8l8.5 6.7" />
      <path d="M5.5 9.5v10h13v-10" />
      <path d="M9.5 19.5v-5.5h5v5.5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.6" />
      <path d="m16 16 5 5" />
    </svg>
  );
}

function CaptureIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

function MemoryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="4" width="14" height="16" rx="2" />
      <path d="M8.5 8h7M8.5 11.5h7M8.5 15h4.5" />
    </svg>
  );
}

function TimelineIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 5v14M5 7h5M5 12h9M5 17h13" />
      <circle cx="5" cy="5" r="1.4" />
      <circle cx="10" cy="7" r="1.4" />
      <circle cx="14" cy="12" r="1.4" />
      <circle cx="18" cy="17" r="1.4" />
    </svg>
  );
}

function ReminderIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2 6 2 7H4c0-1 2-1 2-7" />
      <path d="M10 20h4" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5.5 20c.7-3.4 2.8-5.2 6.5-5.2s5.8 1.8 6.5 5.2" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </svg>
  );
}

function AssistantIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9 12 3.5Z" />
      <path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" />
      <path d="M13 8l4 4-4 4M17 12H8" />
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

function AppearanceIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" /></svg>;
}

function ThemeOptionIcon({ theme }: { theme: "light" | "dark" | "system" }) {
  if (theme === "dark") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z" /></svg>;
  if (theme === "system") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="2" /><path d="M8 22h8M12 18v4" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" /></svg>;
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 22 20H2L12 3Z" />
      <path d="M12 9v5M12 17h.01" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7h.01" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
      <path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17M8 14h3M14 14h3M8 17.5h3" />
    </svg>
  );
}

function ActionIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="m7.5 12 3 3 6-7" />
    </svg>
  );
}

function OpportunityIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v18M3 12h18" />
      <path d="m7 7 10 10M17 7 7 17" />
    </svg>
  );
}

function AchievementIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="5" />
      <path d="M8.5 12 7 21l5-3 5 3-1.5-9" />
      <path d="m10 8 1.3 1.3L14 6.8" />
    </svg>
  );
}

function AnalyticsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  );
}
