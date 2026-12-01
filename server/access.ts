const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

const PROXY_HEADERS = [
  "x-forwarded-host",
  "x-forwarded-for",
  "forwarded",
  "tailscale-funnel-request",
  "cf-connecting-ip",
]

/**
 * Distinguishes direct local access (localhost / 127.0.0.1) from public traffic arriving
 * through a tunnel or reverse proxy (Tailscale Funnel, Cloudflare Tunnel, ngrok, etc.).
 * Public requests are restricted strictly to /s/<token> and that shared file's assets.
 */
export function isLocalRequest(req: Request): boolean {
  for (const h of PROXY_HEADERS) {
    if (req.headers.has(h)) return false
  }
  const host = req.headers.get("host")
  if (!host) return false
  const hostname = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]!
  return LOCAL_HOSTS.has(hostname.toLowerCase())
}
