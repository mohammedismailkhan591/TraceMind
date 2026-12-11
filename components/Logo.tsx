"use client";

import Link from "next/link";
import TraceMindLogo from "./TraceMindLogo";

type LogoProps = {
  variant?: "full" | "compact";
  className?: string;
};

export default function Logo({ variant = "full", className = "" }: LogoProps) {
  return (
    <Link href="/" className={`logo logo-${variant} ${className}`.trim()} aria-label="TraceMind home" data-logo-root="true">
      <span className="logo-mark" data-logo-part="mark" aria-hidden="true">
        <TraceMindLogo />
      </span>
      <span className="logo-wordmark" data-logo-part="wordmark">Trace<span>Mind</span></span>

      <style jsx>{`
        :global(.logo) { display:inline-flex; align-items:center; gap:10px; width:fit-content; color:var(--foreground,#171717); text-decoration:none; font-family:var(--font-sora),Geist,Inter,ui-sans-serif,system-ui,sans-serif; font-size:20px; font-weight:600; letter-spacing:-0.5px; white-space:nowrap; }
        .logo-mark { display:grid; width:38px; height:38px; flex:0 0 38px; place-items:center; overflow:hidden; border-radius:0; background:transparent; box-shadow:none; transition: transform .18s ease; }
        :global(.logo):hover .logo-mark { transform: scale(1.06); }
        .logo-mark img { width:100%; height:100%; display:block; object-fit:contain; }
        .logo-wordmark span { color:var(--brand,#7c3aed); }
        :global(.logo-compact) { gap:8px; font-size:16px; }
        :global(.logo-compact .logo-mark) { width:35px; height:35px; flex-basis:35px; border-radius:10px; }
        @media (max-width:480px) { :global(.logo){font-size:18px}.logo-mark{width:34px;height:34px;flex-basis:34px;border-radius:9px} }
        @media (prefers-reduced-motion:reduce) { .logo,.logo * { transition:none!important } }
      `}</style>
    </Link>
  );
}
