import { describe, expect, it } from "vitest";
import { documentType, fitSize, formatFileSize, kindOf, MAX_FILE_BYTES } from "@/features/atlas/ui/commentFiles";
import { readFileInfo, servedAs, storageKey } from "../../server/commentFiles";
import { resolveStorageEnv, signUpload } from "../../server/storage";

describe("files attached to comments", () => {
  it("shows only what every browser can, and offers the rest as a download", () => {
    expect(kindOf("image/webp")).toBe("image");
    expect(kindOf("video/mp4")).toBe("video");
    expect(kindOf("image/svg+xml")).toBe("file");
    expect(kindOf("image/heic")).toBe("file");
    expect(kindOf("")).toBe("file");
  });

  it("shrinks large pictures to 1920 px and never enlarges", () => {
    expect(fitSize(4000, 3000)).toEqual([1920, 1440]);
    expect(fitSize(1000, 4000)).toEqual([480, 1920]);
    expect(fitSize(640, 480)).toEqual([640, 480]);
  });

  it("labels files by extension and size", () => {
    expect(documentType("Báo cáo.XLSX")).toEqual({ ext: "xlsx", tone: "excel" });
    expect(documentType("README")).toEqual({ ext: "file", tone: "other" });
    expect(formatFileSize(340_992)).toBe("333.0 KB");
  });

  it("checks what the browser says about a file", () => {
    expect(readFileInfo({ name: "../a\\b.png", type: "image/png", size: 5, width: 10, height: 20 })).toEqual({
      name: ".._a_b.png", type: "image/png", size: 5, width: 10, height: 20,
    });
    expect(readFileInfo({ size: 5, type: "bad type\r\n" })).toEqual({ name: "file", type: "application/octet-stream", size: 5 });
    expect(() => readFileInfo({ size: 0 })).toThrow();
    expect(() => readFileInfo({ size: MAX_FILE_BYTES + 1 })).toThrow();
    expect(readFileInfo({ size: MAX_FILE_BYTES }).size).toBe(MAX_FILE_BYTES);
  });

  it("keeps user text out of the object key and never serves a page in place", () => {
    expect(storageKey("a/../b", "x.PNG")).toMatch(/^xray-mirror\/comments\/a____b\/[\w-]{36}\.png$/);
    expect(storageKey("u", "no extension")).toMatch(/\.bin$/);
    expect(servedAs({ name: "a.html", type: "text/html" }, false)).toMatchObject({ type: "application/octet-stream" });
    expect(servedAs({ name: "a.html", type: "text/html" }, false).disposition).toMatch(/^attachment/);
    expect(servedAs({ name: 'ả"nh.png', type: "image/png" }, false).disposition).toBe(
      "inline; filename=\"__nh.png\"; filename*=UTF-8''%E1%BA%A3%22nh.png",
    );
  });

  it("signs the type and the size into the upload address", async () => {
    expect(resolveStorageEnv({ S3_BUCKET_NAME: "b" })).toBeNull();
    const env = resolveStorageEnv({ S3_BUCKET_NAME: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", S3_ENDPOINT: "https://files.example" })!;
    const url = new URL(await signUpload(env, "x/y.png", "image/png", 5));
    expect(url.origin + url.pathname).toBe("https://files.example/b/x/y.png");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect([...url.searchParams.keys()].some((k) => /checksum/i.test(k))).toBe(false);
  });
});
