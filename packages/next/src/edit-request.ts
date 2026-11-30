import { isVerifiedEditUrl } from "@cmssy/core";

interface EditRequestLike {
  nextUrl: {
    searchParams: {
      getAll: (name: string) => string[];
      get: (name: string) => string | null;
    };
  };
}

export async function isCmssyEditRequest(
  request: EditRequestLike,
  config: { draftSecret: string },
): Promise<boolean> {
  return isVerifiedEditUrl(request.nextUrl, config);
}
