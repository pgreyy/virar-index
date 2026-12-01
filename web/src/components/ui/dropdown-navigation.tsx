"use client";
// Dropdown navigation (adapted from a shadcn-style community component): a hover pill that slides between items
// (framer-motion layoutId), and per-item mega menus that morph into each other. Adapted for this app:
// - typed props (a list of items), real links through next/link instead of href="#"
// - the pill rests on the current page and slides to the hovered or focused item
// - keyboard: focusing an item opens its menu, Escape closes it; buttons carry aria-expanded and aria-controls
// - no page wrapper: it renders just the <nav>, so it sits inside the header
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ElementType } from "react";
import { MENU_MOTION } from "@/components/ui/menu";
import { INDICATOR_SPRING } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

export type NavSubItem = { label: string; description: string; icon: ElementType; href: string };
export type NavItem = {
  id: number;
  label: string;
  href: string;
  subMenus?: { title: string; items: NavSubItem[] }[];
};

/** The menu's drop container: left-aligned to its item, nudged left only if it would cross the viewport's right edge. */
function MenuFrame({ id, children }: { id: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setShift((cur) => {
      // the measured box already includes the current shift; add it back to get the unshifted right edge
      const over = el.getBoundingClientRect().right + cur - (document.documentElement.clientWidth - 16);
      return over > 0 ? Math.ceil(over) : 0;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="absolute left-0 top-full z-50 w-auto pt-2" id={id} style={shift ? { transform: `translateX(${-shift}px)` } : undefined}>
      {children}
    </div>
  );
}

export function DropdownNavigation({ navItems, activeId, className }: { navItems: NavItem[]; activeId?: number | null; className?: string }) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [isHover, setIsHover] = useState<number | null>(null);
  const uid = useId();
  const pillOn = isHover ?? activeId ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenMenu(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <nav aria-label="Main" className={cn("relative", className)}>
      <ul className="relative flex items-center space-x-0" onMouseLeave={() => { setIsHover(null); setOpenMenu(null); }}>
        {navItems.map((navItem) => {
          const menuId = `${uid}-menu-${navItem.id}`;
          const open = openMenu === navItem.label && !!navItem.subMenus;
          return (
            <li
              key={navItem.label}
              className="relative"
              onMouseEnter={() => { setOpenMenu(navItem.label); setIsHover(navItem.id); }}
              onFocus={() => { setOpenMenu(navItem.label); setIsHover(navItem.id); }}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setOpenMenu(null); setIsHover(null); } }}
            >
              <Link
                href={navItem.href}
                aria-current={activeId === navItem.id ? "page" : undefined}
                aria-haspopup={navItem.subMenus ? "true" : undefined}
                aria-expanded={navItem.subMenus ? open : undefined}
                aria-controls={navItem.subMenus ? menuId : undefined}
                className={cn(
                  "group relative flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition-[color,transform] duration-150 active:scale-[0.97] active:duration-100 motion-reduce:active:scale-100",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
                  activeId === navItem.id ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="relative z-10">{navItem.label}</span>
                {navItem.subMenus && (
                  <ChevronDown aria-hidden="true"
                    className={cn("relative z-10 h-4 w-4 transition-transform duration-300 group-hover:rotate-180", open && "rotate-180")} />
                )}
                {pillOn === navItem.id && (
                  <motion.div layoutId={`${uid}-hover-bg`} className="absolute inset-0 size-full bg-primary/10" style={{ borderRadius: 99 }}
                    transition={INDICATOR_SPRING} />
                )}
              </Link>

              <AnimatePresence>
                {open && (
                  <MenuFrame id={menuId}>
                    <motion.div
                      className="w-max border border-border bg-popover p-4"
                      style={{ borderRadius: 16, boxShadow: "var(--shadow-popover)" }}
                      layoutId={`${uid}-menu`}
                      {...MENU_MOTION}
                    >
                      <div className="flex w-fit shrink-0 space-x-9 overflow-hidden">
                        {navItem.subMenus!.map((sub) => (
                          <motion.div layout className="w-full" key={sub.title}>
                            <h3 className="mb-4 text-sm font-medium capitalize text-muted-foreground">{sub.title}</h3>
                            <ul className="space-y-6">
                              {sub.items.map((item) => {
                                const Icon = item.icon;
                                return (
                                  <li key={item.label}>
                                    <Link href={item.href} onClick={() => setOpenMenu(null)}
                                      className="group -m-2 flex items-start space-x-3 rounded-xl p-2 transition-colors duration-150 hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none motion-reduce:transition-none">
                                      <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors duration-300 group-hover:bg-accent group-hover:text-accent-foreground">
                                        <Icon className="h-5 w-5 flex-none" aria-hidden="true" />
                                      </div>
                                      <div className="w-max leading-5">
                                        <p className="shrink-0 text-sm font-medium text-foreground">{item.label}</p>
                                        <p className="shrink-0 text-xs text-muted-foreground transition-colors duration-300 group-hover:text-foreground">{item.description}</p>
                                      </div>
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          </motion.div>
                        ))}
                      </div>
                    </motion.div>
                  </MenuFrame>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
