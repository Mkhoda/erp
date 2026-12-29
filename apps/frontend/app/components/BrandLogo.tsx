/* eslint-disable @next/next/no-img-element */
import React from "react";

const SIZE = { mark: [262, 256], horizontal: [519, 224], vertical: [343, 480] } as const;

/**
 * The Andishkadeh Arzesh logo. Both colour versions are in the page and CSS shows the one that fits the theme, so
 * there is no flash or script; the hidden one is lazy and is never downloaded. Set the size with a height class.
 * `tone="dark"` forces the version made for dark grounds.
 */
export default function BrandLogo({ variant = "mark", tone, className = "h-10" }: {
  variant?: keyof typeof SIZE; tone?: "dark"; className?: string;
}) {
  const [width, height] = SIZE[variant];
  const img = (suffix: string, show: string, alt: string) => (
    <img src={`/brand/logo-${variant}${suffix}.webp`} width={width} height={height} alt={alt} loading="lazy" className={`${className} w-auto ${show}`} />
  );
  if (tone === "dark") return img("-dark", "", "اندیشکده ارزش");
  return <>{img("", "dark:hidden", "اندیشکده ارزش")}{img("-dark", "hidden dark:block", "اندیشکده ارزش")}</>;
}
