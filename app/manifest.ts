import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MagangHub Auto Absen",
    short_name: "AutoAbsen",
    description:
      "Penjadwalan otomatis kehadiran dan laporan harian Monev MagangHub Kemnaker.",
    start_url: "/",
    display: "standalone",
    background_color: "#fbf9ff",
    theme_color: "#5637f2",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
