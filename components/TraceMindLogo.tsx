type TraceMindLogoProps = {
  size?: number | string;
  className?: string;
};

/**
 * TraceMind brand mark — geometric "T" in purple gradient on transparent.
 * Single source of truth: public/tracemind-logo.svg
 * (Favicon/PWA tile version: public/tracemind-icon.svg)
 */
export default function TraceMindLogo({ size, className }: TraceMindLogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/tracemind-logo.svg"
      alt="TraceMind logo"
      className={className}
      draggable={false}
      style={{
        width: size ?? "100%",
        height: size ?? "100%",
        display: "block",
        objectFit: "contain",
      }}
    />
  );
}
