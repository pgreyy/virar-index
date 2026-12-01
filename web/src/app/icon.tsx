// 32px favicon, rendered to a static PNG at build time with the light-mode logo values.
import { ImageResponse } from "next/og";
import { LOGO_PATHS } from "@/components/Logo";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <svg width="32" height="32" viewBox="0 0 44 44" xmlns="http://www.w3.org/2000/svg">
        <path d={LOGO_PATHS.pennant} fill="#5F6B7D" />
        <path d={LOGO_PATHS.leftSail} fill="#0D1117" />
        <path d={LOGO_PATHS.rightSail} fill="#0052FF" />
        <path d={LOGO_PATHS.hull} fill="#5F6B7D" />
      </svg>
    ),
    size,
  );
}
