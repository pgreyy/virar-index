import { readFileSync } from "node:fs";
import path from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/docs/Markdown";
import { Contracts } from "@/components/docs/Contracts";
import { Risks } from "@/components/docs/Risks";
import { Roadmap } from "@/components/docs/Roadmap";

const DOCS = [
  { slug: "paper", label: "Technical paper", file: "TECHNICAL_PAPER.md" },
  { slug: "glossary", label: "Glossary", file: "GLOSSARY.md" },
  { slug: "contracts", label: "Contracts" },
  { slug: "risks", label: "Risks" },
  { slug: "roadmap", label: "What's next", file: "ROADMAP.md" },
] as const;

export const revalidate = 86400;
export const dynamicParams = false;
export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = DOCS.find((x) => x.slug === slug);
  return { title: `${d?.label ?? "Docs"} · Virar Index` };
}

const readDoc = (file: string) => readFileSync(path.join(process.cwd(), "..", "docs", file), "utf8");

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = DOCS.find((x) => x.slug === slug);
  if (!doc) notFound();
  return (
    <div className="mx-auto grid max-w-page grid-cols-1 gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12">
      <nav className="lg:col-span-3" aria-label="Docs">
        <div className="t-label mb-3">Docs</div>
        <ul className="num flex gap-1 overflow-x-auto text-sm lg:sticky lg:top-28 lg:block lg:space-y-1">
          <li className="shrink-0">
            <a href="/whitepaper.pdf" target="_blank" rel="noreferrer" className="block whitespace-nowrap rounded-[3px] px-3 py-2 text-ink2 hover:text-ink">
              Whitepaper (PDF) ↗
            </a>
          </li>
          {DOCS.map((d) => (
            <li key={d.slug} className="shrink-0">
              <Link href={`/docs/${d.slug}`} aria-current={d.slug === slug ? "page" : undefined}
                className={`block whitespace-nowrap rounded-[3px] px-3 py-2 ${d.slug === slug ? "bg-subtle font-semibold text-ink" : "text-ink2 hover:text-ink"}`}>
                {d.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <article className="min-w-0 lg:col-span-9">
        {slug === "roadmap" ? <Roadmap source={readDoc("ROADMAP.md")} /> : "file" in doc ? <Markdown source={readDoc(doc.file)} /> : slug === "contracts" ? <Contracts /> : <Risks />}
      </article>
    </div>
  );
}
