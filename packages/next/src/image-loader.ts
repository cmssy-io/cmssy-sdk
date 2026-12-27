import type { ImageLoaderProps } from "next/image";

const origin = "https://assets.cmssy.io";

/** Keep existing crops, signed URLs, GIFs and vectors intact. */
export function canResizeImage(src: string): boolean {
  if (!src.startsWith(origin + "/") || /[?#]/.test(src)) return false;
  const { pathname } = new URL(src);
  return (
    !pathname.startsWith("/cdn-cgi/") &&
    /\.(png|jpe?g|webp|avif)$/i.test(pathname)
  );
}

/** Serve next/image candidates directly from the cmssy CDN. */
export default function cmssyImageLoader({
  src,
  width,
  quality,
}: ImageLoaderProps): string {
  if (!canResizeImage(src)) return src;

  const url = new URL(src);
  url.pathname = `/cdn-cgi/image/format=auto,width=${width},fit=scale-down,quality=${quality ?? 80}${url.pathname}`;
  return url.href;
}
