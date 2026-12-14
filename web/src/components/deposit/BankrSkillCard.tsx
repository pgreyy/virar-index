"use client";
// The live Bankr agent skill (skills/virar): install line and example commands, each with a copy button.
// The commands are the capability prompts in skills/virar/SKILL.md.
import { Check, Copy } from "lucide-react";
import { useState } from "react";

const SKILL_URL = "https://github.com/pgreyy/virar-index/tree/main/skills/virar";
const INSTALL = `install the virar skill from ${SKILL_URL}`;
const COMMANDS = [
  { label: "Deposit", text: "Put $50 in the Flagship" },
  { label: "Switch", text: "Switch $200 from Defensive to Flagship" },
  { label: "What flipped", text: "What flipped today?" },
  { label: "Your position", text: "My Virar portfolio" },
  { label: "Index status", text: "What's Virar doing?" },
];

function CopyRow({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="flex items-center gap-2 rounded-[3px] border border-line-subtle bg-canvas py-1.5 pl-3 pr-1.5">
      {label && <span className="w-24 shrink-0 text-[10px] uppercase tracking-wider text-muted">{label}</span>}
      <code className="min-w-0 flex-1 truncate text-ink" title={text}>{text}</code>
      <button type="button" onClick={copy} aria-label={done ? "Copied" : `Copy: ${text}`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink2 transition-colors duration-150 hover:bg-primary/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {done ? <Check className="h-3.5 w-3.5 text-pos" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
      <span className="sr-only" aria-live="polite">{done ? "Copied" : ""}</span>
    </div>
  );
}

export function BankrSkillCard() {
  return (
    <div className="num space-y-4 rounded-[4px] border border-line-strong bg-surface p-6 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="t-eyebrow text-[10px]">ONCHAIN EXECUTION BY CHAT</div>
          <h2 className="font-display text-xl font-bold">Bankr agent skill</h2>
        </div>
        <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-line-strong px-2.5 py-1 text-[10px] uppercase tracking-wider text-ink">
          <span className="h-2 w-2 rounded-full bg-pos" aria-hidden="true" />Live
        </span>
      </div>
      <p className="text-ink2">Deposit, check what flipped, and read your position by chat. The skill shows a summary and asks before each step is sent from your Bankr wallet.</p>
      <div className="space-y-2">
        <div className="t-label">Install in Bankr</div>
        <CopyRow text={INSTALL} />
      </div>
      <div className="space-y-2">
        <div className="t-label">Try asking</div>
        {COMMANDS.map((c) => <CopyRow key={c.text} label={c.label} text={c.text} />)}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-1">
        <a href={SKILL_URL} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2 hover:no-underline">View skill on GitHub ↗</a>
        <a href="https://bankr.bot" target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2 hover:no-underline">Bankr ↗</a>
      </div>
      <p className="text-muted">Official Bankr listing pending review.</p>
    </div>
  );
}
