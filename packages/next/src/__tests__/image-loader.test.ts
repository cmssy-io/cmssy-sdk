import { describe, expect, it } from "vitest";
import loader, { canResizeImage } from "../image-loader";

const host = "https://assets.cmssy.io";

describe("cmssy image loader", () => {
  it("preserves encoded paths and respects width and quality", () => {
    const src = host + "/site/my%20photo.JPG";
    expect(loader({ src, width: 800, quality: 75 })).toBe(
      host +
        "/cdn-cgi/image/format=auto,width=800,fit=scale-down,quality=75/site/my%20photo.JPG",
    );
  });

  it.each(["jpg", "jpeg", "webp", "avif", "png"])("resizes %s once", (ext) => {
    const src = host + "/site/photo." + ext;
    const url = loader({ src, width: 400 });
    expect(url).toContain("width=400,fit=scale-down,quality=80/");
    expect(loader({ src: url, width: 800 })).toBe(url);
  });

  it.each([
    "/local.png",
    "https://assets.cmssy.io.example.org/file.jpg",
    host + "/photo.png?token=abc",
    host + "/clip.gif",
    host + "/mark.svg",
    host + "/cdn-cgi/image/width=200/file.png",
    "data:image/png;base64,abc",
  ])("passes through %s", (src) => {
    expect(canResizeImage(src)).toBe(false);
    expect(loader({ src, width: 400 })).toBe(src);
  });
});
