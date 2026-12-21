import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { resolveCmssyLocale } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";
import { SiteProviders } from "@/cmssy/site-providers";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{ path?: string[] }>;
};

export default function EditRootLayout(props: LayoutProps) {
  return (
    <Suspense fallback={<html><body aria-busy="true" /></html>}>
      <RequestLayout {...props} />
    </Suspense>
  );
}

async function RequestLayout({ children, params }: LayoutProps) {
  await connection();
  const { path } = await params;
  const locale = await resolveCmssyLocale(cmssy, path);

  return (
    <html lang={locale}>
      <body>
        <SiteProviders>{children}</SiteProviders>
      </body>
    </html>
  );
}
