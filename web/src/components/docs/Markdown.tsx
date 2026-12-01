import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const LINKS: Record<string, string> = { "GLOSSARY.md": "/docs/glossary", "TECHNICAL_PAPER.md": "/docs/paper", "docs/GLOSSARY.md": "/docs/glossary", "docs/TECHNICAL_PAPER.md": "/docs/paper" };

/** GitHub's $`...`$ inline math form is not part of remark-math; turn it into plain $...$ before parsing. */
const prepare = (md: string) => md.replace(/\$`([^`]+)`\$/g, (_, tex) => `$${tex}$`);

export function Markdown({ source }: { source: string }) {
  return (
    <div className="prose-virar">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        components={{
          a: ({ href = "", children }) => {
            const internal = LINKS[href.replace(/^\.\//, "")];
            const ext = /^https?:/.test(href);
            return <a href={internal ?? href} {...(ext ? { target: "_blank", rel: "noreferrer" } : {})}>{children}</a>;
          },
        }}
      >
        {prepare(source)}
      </ReactMarkdown>
    </div>
  );
}
