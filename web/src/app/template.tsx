"use client";
import { useEffect } from "react";

// Surface switch: 150ms fade and scroll to top.
export default function Template({ children }: { children: React.ReactNode }) {
  useEffect(() => { window.scrollTo({ top: 0 }); }, []);
  return <div className="surface-in">{children}</div>;
}
