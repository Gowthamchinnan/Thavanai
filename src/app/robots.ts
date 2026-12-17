import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/login"],
        disallow: [
          "/dashboard",
          "/customers",
          "/loans",
          "/collections",
          "/payments",
          "/reports",
          "/settings",
          "/fund-partners",
          "/platform-admin",
          "/track/",
          "/post-login",
          "/api/",
        ],
      },
    ],
    sitemap: "https://financelender.vercel.app/sitemap.xml",
  };
}
