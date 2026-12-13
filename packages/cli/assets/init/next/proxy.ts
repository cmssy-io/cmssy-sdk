import { createCmssyProxy } from "@cmssy/next/middleware";
import { cmssy } from "@/cmssy.config";

export const proxy = createCmssyProxy(cmssy);

export const config = {
  matcher: [
    "/((?!_next/|api/|\\.well-known/|.*\\.(?:avif|bmp|css|csv|eot|gif|gz|ico|jpeg|jpg|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|wav|webm|webmanifest|webp|woff|woff2|xml|zip)$).*)",
  ],
};
