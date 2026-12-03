"use client";

import { useId } from "react";

type BrandEmblemProps = {
  size?: number | string;
  className?: string;
};

/**
 * TraceMind brand emblem — an abstract neural-memory symbol:
 * interconnected nodes over a purple → electric-blue rounded-square,
 * with a soft highlight, inner glow and a depth ring.
 */
export default function BrandEmblem({ size, className }: BrandEmblemProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const bg = `tmEmblemBg-${uid}`;
  const sheen = `tmEmblemSheen-${uid}`;
  const glow = `tmEmblemGlow-${uid}`;

  return (
    <svg
      viewBox="0 0 48 48"
      width={size ?? "100%"}
      height={size ?? "100%"}
      className={className}
      role="img"
      aria-label="TraceMind"
      style={{ display: "block" }}
    >
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="0.52" stopColor="#6d5cff" />
          <stop offset="1" stopColor="#20b8ff" />
        </linearGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={glow} cx="0.5" cy="0.4" r="0.62">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect
        x="0.5"
        y="0.5"
        width="47"
        height="47"
        rx="13.5"
        fill={`url(#${bg})`}
        stroke="#ffffff"
        strokeOpacity="0.18"
      />
      <rect x="0.5" y="0.5" width="47" height="47" rx="13.5" fill={`url(#${sheen})`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="13.5" fill={`url(#${glow})`} />

      <circle
        cx="24"
        cy="24"
        r="6.4"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.22"
        strokeWidth="1"
      />

      <g
        stroke="#ffffff"
        strokeOpacity="0.5"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      >
        <path d="M24 24 L14 15" />
        <path d="M24 24 L34 14" />
        <path d="M24 24 L36 30" />
        <path d="M24 24 L16 33" />
        <path d="M24 24 L24 12" />
        <path d="M14 15 L34 14" />
        <path d="M34 14 L36 30" />
        <path d="M16 33 L36 30" />
      </g>

      <g fill="#ffffff">
        <circle cx="24" cy="24" r="3.4" fillOpacity="0.95" />
        <circle cx="14" cy="15" r="2.1" fillOpacity="0.85" />
        <circle cx="34" cy="14" r="2.1" fillOpacity="0.85" />
        <circle cx="36" cy="30" r="2.1" fillOpacity="0.85" />
        <circle cx="16" cy="33" r="2.1" fillOpacity="0.85" />
        <circle cx="24" cy="12" r="1.8" fillOpacity="0.8" />
      </g>
    </svg>
  );
}