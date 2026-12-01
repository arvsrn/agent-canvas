import { describe, expect, test } from "bun:test"
import { isLocalRequest } from "./access"
import * as store from "./store"

describe("isLocalRequest", () => {
  test("allows direct localhost requests and blocks tunnel/forwarded requests", () => {
    expect(isLocalRequest(new Request("http://localhost:4747/mcp", { headers: { host: "localhost:4747" } }))).toBe(true)
    expect(isLocalRequest(new Request("http://127.0.0.1:4747/mcp", { headers: { host: "127.0.0.1:4747" } }))).toBe(true)
    expect(isLocalRequest(new Request("http://[::1]:4747/mcp", { headers: { host: "[::1]:4747" } }))).toBe(true)

    expect(isLocalRequest(new Request("http://localhost:4747/mcp", { headers: { host: "my-mac.tail1234.ts.net" } }))).toBe(false)
    expect(
      isLocalRequest(
        new Request("http://localhost:4747/mcp", {
          headers: { host: "localhost:4747", "tailscale-funnel-request": "1" },
        }),
      ),
    ).toBe(false)
    expect(
      isLocalRequest(
        new Request("http://localhost:4747/mcp", {
          headers: { host: "localhost:4747", "x-forwarded-for": "203.0.113.5" },
        }),
      ),
    ).toBe(false)
    expect(
      isLocalRequest(
        new Request("http://localhost:4747/mcp", {
          headers: { host: "localhost:4747", "cf-connecting-ip": "203.0.113.5" },
        }),
      ),
    ).toBe(false)
  })
})

describe("per-file sharing", () => {
  test("creates, rotates, revokes share tokens and scopes assets to the shared file", () => {
    store.createFile({ id: "share-a", name: "Share A" })
    store.createFile({ id: "share-b", name: "Share B" })
    store.upsertSection("share-a", { id: "s", title: "S" })
    store.upsertSection("share-b", { id: "s", title: "S" })
    const hashA = "a".repeat(32)
    const hashB = "b".repeat(32)
    store.addImages("share-a", [{ id: "img-a", title: "A", asset: { hash: hashA, width: 100, height: 100, scale: 1 } }], { section: "s" })
    store.addImages("share-b", [{ id: "img-b", title: "B", asset: { hash: hashB, width: 100, height: 100, scale: 1 } }], { section: "s" })

    expect(store.getShareToken("share-a")).toBeNull()
    const token = store.shareFile("share-a")
    expect(token.length).toBeGreaterThanOrEqual(16)
    expect(store.shareFile("share-a")).toBe(token)
    expect(store.getFileByShareToken(token)?.id).toBe("share-a")

    expect(store.fileHasAsset("share-a", hashA)).toBe(true)
    expect(store.fileHasAsset("share-a", hashB)).toBe(false)

    const rotated = store.shareFile("share-a", { rotate: true })
    expect(rotated).not.toBe(token)
    expect(store.getFileByShareToken(token)).toBeNull()
    expect(store.getFileByShareToken(rotated)?.id).toBe("share-a")

    store.unshareFile("share-a")
    expect(store.getShareToken("share-a")).toBeNull()
    expect(store.getFileByShareToken(rotated)).toBeNull()
  })
})
