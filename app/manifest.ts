import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TraceMind",
    short_name: "TraceMind",
    description: "Your personal memory and reminder workspace.",
    start_url: "/",
    display: "standalone",
    background_color: "#080b24",
    theme_color: "#080b24",
    icons: [
      { src: "/tracemind-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/tracemind-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
