import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    {
      url: "https://financelender.vercel.app/",
      lastModified,
      changeFrequency: "monthly",
      priority: 1,
    },
    {
      url: "https://financelender.vercel.app/login",
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    },
  ];
}
