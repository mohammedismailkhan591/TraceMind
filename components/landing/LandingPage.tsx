"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import TraceMindLogo from "../TraceMindLogo";
import { createClient, isSupabaseConfigured } from "../../lib/supabase";
import styles from "./LandingPage.module.css";

function Icon({ children, size = 22 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function SearchIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="10.8" cy="10.8" r="6.6" />
      <path d="m16 16 5 5" />
    </Icon>
  );
}

function CaptureIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M12 8.2v7.6M8.2 12h7.6" />
    </Icon>
  );
}

function BellIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2 6.5 2 7.5H4C4 15.5 6 15 6 9Z" />
      <path d="M10 20h4" />
    </Icon>
  );
}

function TimelineIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M5 4v16M5 7.5h4.5M5 12h9M5 16.5h13" />
      <circle cx="11" cy="7.5" r="1.3" />
      <circle cx="15.5" cy="12" r="1.3" />
      <circle cx="19.5" cy="16.5" r="1.3" />
    </Icon>
  );
}

function SparkIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M11 3.5 12.7 8.6l5.1 1.7-5.1 1.7L11 17l-1.7-5L4.2 10.3l5.1-1.7L11 3.5Z" />
      <path d="m18.5 14.5.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9.9-2.2Z" />
    </Icon>
  );
}

function CompassIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </Icon>
  );
}

function CheckSquareIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="m7.8 12.3 2.8 2.8 5.6-6.2" />
    </Icon>
  );
}

function TrophyIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 5.5H4a3 3 0 0 0 3 3.6M17 5.5h3a3 3 0 0 1-3 3.6" />
      <path d="M12 14v3M8.5 20.5h7M12 17l-1.6 3.5h3.2L12 17Z" />
    </Icon>
  );
}

function ArrowRightIcon({ size = 17 }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M4 12h15M13.5 6l6 6-6 6" />
    </Icon>
  );
}

function CheckIcon({ size = 15 }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="m4.5 12.5 5 5L19.5 7" />
    </Icon>
  );
}

function MenuIcon() {
  return (
    <Icon size={21}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  );
}

function CloseIcon() {
  return (
    <Icon size={21}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Icon>
  );
}

function CalendarIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="3.5" y="5" width="17" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </Icon>
  );
}

function ClockIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Icon>
  );
}

const FEATURES: Array<{
  icon: ReactNode;
  cyan?: boolean;
  title: string;
  text: string;
}> = [
  {
    icon: <SearchIcon />,
    title: "AI Memory Search",
    text: "Find anything you saved — by meaning, not just keywords. Ask naturally and jump straight to the right memory.",
  },
  {
    icon: <CaptureIcon />,
    cyan: true,
    title: "Smart Capture",
    text: "Save text, links, screenshots, PDFs and voice notes in seconds. TraceMind reads, summarizes and files them for you.",
  },
  {
    icon: <BellIcon />,
    title: "Intelligent Reminders",
    text: "Deadlines captured from your memories turn into timely reminders, so important dates never slip past you.",
  },
  {
    icon: <TimelineIcon />,
    cyan: true,
    title: "Memory Timeline",
    text: "Revisit your memories in chronological order and see how your notes, events and milestones connect over time.",
  },
  {
    icon: <SparkIcon />,
    title: "AI Assistant",
    text: "Ask questions across everything you have saved and get answers grounded in your own memories, with sources you can open.",
  },
  {
    icon: <CompassIcon />,
    cyan: true,
    title: "Opportunities Management",
    text: "Track scholarships, jobs, hackathons and applications in one place — with deadlines, priorities and status at a glance.",
  },
  {
    icon: <CheckSquareIcon />,
    title: "Action Items",
    text: "Turn saved information into clear next steps. Prioritize tasks, set due dates and check them off as you go.",
  },
  {
    icon: <TrophyIcon />,
    cyan: true,
    title: "Achievements",
    text: "Record your milestones and watch your progress grow. Celebrate what you have accomplished, all in one workspace.",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Capture",
    text: "Save text, links, screenshots, PDFs and voice notes.",
  },
  {
    number: "02",
    title: "Organize",
    text: "Let AI analyze and organize your information.",
  },
  {
    number: "03",
    title: "Remember",
    text: "Find saved information whenever you need it.",
  },
  {
    number: "04",
    title: "Take Action",
    text: "Manage deadlines, tasks, opportunities and reminders.",
  },
];

const AUDIENCES = [
  {
    title: "Students",
    text: "Keep class notes, scholarship deadlines and application dates findable in one calm library.",
  },
  {
    title: "Developers",
    text: "Save references, snippets and project notes — then retrieve them the moment you need them.",
  },
  {
    title: "Professionals",
    text: "Capture meeting outcomes, deadlines and follow-ups without losing them in scattered apps.",
  },
  {
    title: "Entrepreneurs",
    text: "Track opportunities, ideas and action items while you build, so nothing important is forgotten.",
  },
];

function DashboardPreview({ detailed = false }: { detailed?: boolean }) {
  return (
    <div className={styles.previewWindow} aria-hidden={detailed ? undefined : true}>
      <div className={styles.previewTop}>
        <div className={styles.windowDots} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <span className={styles.previewTopLabel}>TraceMind Workspace</span>
        <span className={styles.previewBadge}>Preview</span>
      </div>

      <div className={styles.previewBody}>
        <div className={styles.previewGreeting}>
          <small>Control Center</small>
          <h3>Good evening, there.</h3>
          <p>Here is your workspace at a glance.</p>
        </div>

        <div className={styles.previewSearch}>
          <SearchIcon size={16} />
          <span>Search anything you remember...</span>
          <kbd>Search</kbd>
        </div>

        <div className={styles.previewStats}>
          <div className={styles.previewStat}>
            <strong>128</strong>
            <span>Memories</span>
          </div>
          <div className={styles.previewStat}>
            <strong>06</strong>
            <span>Deadlines</span>
          </div>
          <div className={styles.previewStat}>
            <strong>03</strong>
            <span>Reminders</span>
          </div>
        </div>

        <div className={styles.previewRow}>
          <span className={`${styles.previewRowIcon} ${styles.previewRowIconCyan}`}>
            <CalendarIcon size={18} />
          </span>
          <div className={styles.previewRowText}>
            <strong>Scholarship application deadline</strong>
            <small>Memory · Education</small>
          </div>
          <span className={`${styles.previewPill} ${styles.previewPillCyan}`}>Upcoming</span>
        </div>

        <div className={styles.previewRow}>
          <span className={styles.previewRowIcon}>
            <CheckSquareIcon size={18} />
          </span>
          <div className={styles.previewRowText}>
            <strong>Prepare project notes for review</strong>
            <small>Action item · High priority</small>
          </div>
          <span className={styles.previewPill}>Pending</span>
        </div>

        {detailed && (
          <div className={styles.previewSpotlight}>
            <span className={`${styles.previewRowIcon} ${styles.previewRowIconCyan}`}>
              <BellIcon size={18} />
            </span>
            <div className={styles.previewRowText}>
              <strong>Next reminder</strong>
              <small>Deadline checkpoint for your saved memory</small>
            </div>
            <span className={styles.previewPill}>Scheduled</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function LandingPage() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session?.user) {
        router.replace("/dashboard");
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const closeMenu = () => setMenuOpen(false);
  const year = new Date().getFullYear();

  return (
    <div className={styles.landing} id="home">
      <header className={`${styles.nav} ${scrolled ? styles.navScrolled : ""}`}>
        <nav className={styles.navInner} aria-label="Main navigation">
          <a href="#home" className={styles.brand} aria-label="TraceMind home" data-logo-root="true">
            <span className={styles.brandMark} data-logo-part="mark" aria-hidden="true">
              <TraceMindLogo />
            </span>
            <span data-logo-part="wordmark">
              Trace<span className={styles.brandMind}>Mind</span>
            </span>
          </a>

          <div className={styles.navLinks}>
            <a href="#home" className={styles.navLink}>
              Home
            </a>
            <a href="#features" className={styles.navLink}>
              Features
            </a>
            <a href="#how-it-works" className={styles.navLink}>
              How It Works
            </a>
            <a href="#about" className={styles.navLink}>
              About
            </a>
          </div>

          <div className={styles.navActions}>
            <Link href="/login" className={styles.loginLink}>
              Login
            </Link>
            <Link href="/signup" className={styles.getStartedLink}>
              Get Started
              <ArrowRightIcon size={15} />
            </Link>
            <button
              type="button"
              className={styles.menuButton}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="landing-mobile-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <CloseIcon /> : <MenuIcon />}
            </button>
          </div>
        </nav>

        <div
          id="landing-mobile-menu"
          className={`${styles.mobileMenu} ${menuOpen ? styles.mobileMenuOpen : ""}`}
        >
          <a href="#home" className={styles.mobileMenuLink} onClick={closeMenu}>
            Home
          </a>
          <a href="#features" className={styles.mobileMenuLink} onClick={closeMenu}>
            Features
          </a>
          <a href="#how-it-works" className={styles.mobileMenuLink} onClick={closeMenu}>
            How It Works
          </a>
          <a href="#about" className={styles.mobileMenuLink} onClick={closeMenu}>
            About
          </a>
          <div className={styles.mobileMenuActions}>
            <Link href="/login" className={styles.mobileLoginLink} onClick={closeMenu}>
              Login
            </Link>
            <Link href="/signup" className={styles.getStartedLink} onClick={closeMenu}>
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className={styles.hero}>
          <div className={styles.container}>
            <div className={styles.heroGrid}>
              <div>
                <span className={styles.heroBadge}>
                  <span className={styles.heroBadgeDot} aria-hidden="true" />
                  Your AI-powered memory workspace
                </span>
                <h1 className={styles.heroTitle}>
                  Your Memory.
                  <br />
                  Organized.
                  <br />
                  <span className={styles.heroTitleGradient}>Found Instantly.</span>
                </h1>
                <p className={styles.heroDescription}>
                  Capture your ideas, organize important information, remember
                  deadlines, and find anything instantly with your personal
                  AI-powered memory workspace.
                </p>
                <div className={styles.heroActions}>
                  <Link href="/signup" className={styles.btnPrimary}>
                    Get Started Free
                    <ArrowRightIcon />
                  </Link>
                  <a href="#features" className={styles.btnGhost}>
                    Explore Features
                  </a>
                </div>
                <div className={styles.heroTrust}>
                  <span className={styles.heroTrustItem}>
                    <CheckIcon /> Screenshots, PDFs, links &amp; voice notes
                  </span>
                  <span className={styles.heroTrustItem}>
                    <CheckIcon /> Your memories stay private to your account
                  </span>
                </div>
              </div>

              <div className={styles.heroVisual}>
                <div className={styles.heroVisualGlow} aria-hidden="true" />
                <DashboardPreview />
                <div className={`${styles.floatingChip} ${styles.floatingChipTop}`} aria-hidden="true">
                  <span className={styles.floatingChipIcon}>
                    <SparkIcon size={18} />
                  </span>
                  <span>
                    <strong>AI Assistant</strong>
                    <small>Answers from your memories</small>
                  </span>
                </div>
                <div className={`${styles.floatingChip} ${styles.floatingChipBottom}`} aria-hidden="true">
                  <span className={`${styles.floatingChipIcon} ${styles.floatingChipIconCyan}`}>
                    <ClockIcon size={18} />
                  </span>
                  <span>
                    <strong>Smart Reminders</strong>
                    <small>Never miss a deadline</small>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className={`${styles.section} ${styles.sectionShell}`}>
          <div className={styles.container}>
            <div className={styles.sectionHead}>
              <span className={styles.eyebrow}>Features</span>
              <h2 className={styles.sectionTitle}>Everything your memory needs, in one workspace</h2>
              <p className={styles.sectionSub}>
                TraceMind brings capture, search, reminders and planning together
                so important information is always within reach.
              </p>
            </div>

            <div className={styles.featureGrid}>
              {FEATURES.map((feature) => (
                <article key={feature.title} className={styles.featureCard}>
                  <div className={`${styles.featureIcon} ${feature.cyan ? styles.featureIconCyan : ""}`}>
                    {feature.icon}
                  </div>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className={`${styles.section} ${styles.sectionAlt} ${styles.sectionShell}`}>
          <div className={styles.container}>
            <div className={styles.sectionHead}>
              <span className={styles.eyebrow}>How It Works</span>
              <h2 className={styles.sectionTitle}>From capture to action in four steps</h2>
              <p className={styles.sectionSub}>
                Save it once. TraceMind keeps it organized, reminds you at the
                right time, and helps you act on it.
              </p>
            </div>

            <div className={styles.stepGrid}>
              {STEPS.map((step) => (
                <article key={step.number} className={styles.stepCard}>
                  <div className={styles.stepNumber}>{step.number}</div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Dashboard preview */}
        <section id="preview" className={`${styles.section} ${styles.sectionShell}`}>
          <div className={styles.container}>
            <div className={styles.sectionHead}>
              <span className={styles.eyebrow}>Dashboard Preview</span>
              <h2 className={styles.sectionTitle}>Your workspace, at a glance</h2>
              <p className={styles.sectionSub}>
                Memories, deadlines, reminders, tasks and opportunities —
                summarized the moment you open TraceMind.
              </p>
            </div>

            <div className={styles.previewSectionWrap}>
              <DashboardPreview detailed />
              <p className={styles.previewCaption}>
                Illustrative preview of the TraceMind workspace. After you sign
                in, your dashboard shows your own saved information.
              </p>
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className={`${styles.section} ${styles.sectionAlt} ${styles.sectionShell}`}>
          <div className={styles.container}>
            <div className={styles.aboutGrid}>
              <div className={styles.aboutCopy}>
                <span className={styles.aboutEyebrow}>About TraceMind</span>
                <h2>Built for the things you never want to lose</h2>
                <p>
                  TraceMind is an AI-powered personal memory and productivity
                  platform designed to help students, developers, professionals
                  and entrepreneurs capture, organize, retrieve and act on
                  important information.
                </p>
                <p>
                  Instead of scattering ideas across screenshots, chats and
                  documents, save them once in TraceMind — then search, revisit
                  and act on them whenever you need to.
                </p>
              </div>

              <div className={styles.audienceGrid}>
                {AUDIENCES.map((audience) => (
                  <article key={audience.title} className={styles.audienceCard}>
                    <h3>{audience.title}</h3>
                    <p>{audience.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className={styles.section}>
          <div className={styles.container}>
            <div className={styles.ctaPanel}>
              <h2>Never Lose an Important Idea Again.</h2>
              <p>Start building your personal knowledge workspace with TraceMind.</p>
              <Link href="/signup" className={styles.btnPrimary}>
                Create Your Free Account
                <ArrowRightIcon />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerGrid}>
            <div>
              <a href="#home" className={styles.brand} aria-label="TraceMind home" data-logo-root="true">
                <span className={styles.brandMark} data-logo-part="mark" aria-hidden="true">
                  <TraceMindLogo />
                </span>
                <span data-logo-part="wordmark">
                  Trace<span className={styles.brandMind}>Mind</span>
                </span>
              </a>
              <p className={styles.footerDesc}>
                Your memory, organized. Capture ideas, deadlines and
                opportunities — and find anything instantly.
              </p>
            </div>

            <nav aria-label="Product">
              <h3 className={styles.footerHeading}>Product</h3>
              <div className={styles.footerLinks}>
                <a href="#features" className={styles.footerLink}>
                  Features
                </a>
                <a href="#how-it-works" className={styles.footerLink}>
                  How It Works
                </a>
                <a href="#about" className={styles.footerLink}>
                  About
                </a>
              </div>
            </nav>

            <nav aria-label="Account">
              <h3 className={styles.footerHeading}>Account</h3>
              <div className={styles.footerLinks}>
                <Link href="/login" className={styles.footerLink}>
                  Login
                </Link>
                <Link href="/signup" className={styles.footerLink}>
                  Create Account
                </Link>
              </div>
            </nav>
          </div>

          <div className={styles.footerBottom}>
            <span>© {year} TraceMind. All rights reserved.</span>
            <div className={styles.footerLegal}>
              <Link href="/privacy" className={styles.footerLink}>
                Privacy Policy
              </Link>
              <Link href="/terms" className={styles.footerLink}>
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
