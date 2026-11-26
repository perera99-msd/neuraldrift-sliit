import React from "react";

export function BrandMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    // Static export: served from /zentio-mark.svg (project/web/public) with images.unoptimized.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/zentio-mark.svg"
      alt="Zentio"
      width={size}
      height={size}
      className={`shrink-0 rounded-lg ${className}`}
    />
  );
}
