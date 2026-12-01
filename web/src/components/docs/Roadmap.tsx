// /docs/roadmap: docs/ROADMAP.md as a premium layout. The summary table becomes numbered cards (3 x 2 on desktop), each feature
// section gets its number set large beside the heading; the intro, "Also on the way" and the disclaimer stay as text.
// Everything comes from the markdown file, so editing ROADMAP.md updates the page.
import { Markdown } from "@/components/docs/Markdown";
import { Reveal } from "@/components/docs/Reveal";

type Card = { n: string; title: string; line: string; status: string; id: string };
type Feature = { n: string; title: string; id: string; body: string };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const plain = (s: string) => s.replace(/\*\*/g, "").trim();

function parse(md: string) {
  const [head = "", features = "", tail = ""] = md.split(/\n---\n/);
  const lines = head.split("\n");
  const firstRow = lines.findIndex((l) => l.trim().startsWith("|"));
  const intro = lines.slice(0, firstRow === -1 ? lines.length : firstRow).join("\n").trim();
  const cards: Card[] = lines
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => {
      const [n, title, line, status] = l.split("|").slice(1, 5).map((c) => c.trim());
      return { n, title: plain(title), line, status, id: slug(plain(title)) };
    });
  const list: Feature[] = features
    .split(/\n(?=## )/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith("## "))
    .map((s) => {
      const [h, ...rest] = s.split("\n");
      const m = h.replace(/^##\s*/, "").match(/^(\d+)\s*·\s*(.+)$/);
      const title = m ? m[2].trim() : h.replace(/^##\s*/, "");
      return { n: m ? m[1] : "", title, id: slug(title), body: rest.join("\n").trim() };
    });
  return { intro, cards, features: list, tail: tail.trim() };
}

/** Status pill: the hero's rounded pill; "Next up" carries the accent. */
function Status({ status }: { status: string }) {
  const next = /next/i.test(status);
  return (
    <span className={`num inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-wider ${
      next ? "border-transparent bg-accent text-on-accent" : status === "Exploring" ? "border-line-subtle text-muted" : "border-line-strong text-ink"}`}>
      {status}
    </span>
  );
}

export function Roadmap({ source }: { source: string }) {
  const { intro, cards, features, tail } = parse(source);
  return (
    <Reveal>
      <Markdown source={intro} />

      <ol className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Roadmap at a glance">
        {cards.map((c) => (
          <li key={c.n} data-reveal className="reveal">
            <a href={`#${c.id}`}
              className="group flex h-full flex-col gap-3 rounded-[4px] border border-line-strong bg-surface p-5 transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <span className="font-display text-3xl font-bold leading-none text-accent">{c.n}</span>
              <span className="font-display text-lg font-bold leading-snug text-ink">{c.title}</span>
              <span className="flex-1 text-sm leading-relaxed text-ink2">{c.line}</span>
              <span><Status status={c.status} /></span>
            </a>
          </li>
        ))}
      </ol>

      <div className="mt-14 space-y-14">
        {features.map((f) => {
          const status = cards.find((c) => c.id === f.id)?.status;
          return (
            <section key={f.id} id={f.id} data-reveal className="reveal scroll-mt-32 border-t border-line-subtle pt-10 sm:grid sm:grid-cols-[7rem_1fr] sm:gap-8">
              <div aria-hidden="true" className="font-display text-6xl font-bold leading-none text-accent sm:text-7xl" style={{ fontVariantNumeric: "tabular-nums" }}>{f.n}</div>
              <div className="mt-3 min-w-0 sm:mt-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display text-2xl font-bold text-ink"><span className="sr-only">{f.n} · </span>{f.title}</h2>
                  {status && <Status status={status} />}
                </div>
                <Markdown source={f.body} />
              </div>
            </section>
          );
        })}
      </div>

      <div data-reveal className="reveal mt-14 border-t border-line-subtle pt-6"><Markdown source={tail} /></div>
    </Reveal>
  );
}
