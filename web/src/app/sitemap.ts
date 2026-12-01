import type { MetadataRoute } from "next";

const SITE = "https://virar.greyy.cc";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const live = (path: string, priority: number) => ({ url: `${SITE}${path}`, lastModified: now, changeFrequency: "hourly" as const, priority });
  const doc = (path: string, priority: number) => ({ url: `${SITE}${path}`, lastModified: now, changeFrequency: "weekly" as const, priority });
  return [
    live("/", 1),
    live("/indexes", 0.9),
    live("/rivals", 0.9),
    live("/portfolio", 0.5),
    live("/deposit", 0.7),
    doc("/docs/paper", 0.8),
    doc("/docs/glossary", 0.6),
    doc("/docs/contracts", 0.7),
    doc("/docs/risks", 0.7),
    doc("/docs/roadmap", 0.6),
    doc("/whitepaper.pdf", 0.8),
    doc("/llms.txt", 0.6),
  ];
}
