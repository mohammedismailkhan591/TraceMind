import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TraceMind",
    short_name: "TraceMind",
    description: "Your personal memory and reminder workspace.",
    start_url: "/",
    display: "standalone",
    background_color: "#07102f",
    theme_color: "#0d1b48",
    icons: [
      { src: "/tracemind-brain-logo.webp", sizes: "192x192", type: "image/webp", purpose: "any" },
      { src: "/tracemind-brain-logo.webp", sizes: "512x512", type: "image/webp", purpose: "maskable" },
    ],
  };
}
