import type { NextConfig } from "next";
const dev = process.env.NODE_ENV !== "production";
const csp = ["default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", `connect-src 'self'${dev ? " ws:" : ""}`, "frame-ancestors 'none'", "form-action 'self'", "base-uri 'self'", "object-src 'none'"].join("; ");
export default {
  serverExternalPackages: ["pdfkit", "exceljs", "pg", "jszip"],
  outputFileTracingIncludes: { "/**": ["./assets/fonts/*.ttf"] },
  outputFileTracingExcludes: { "/**": ["./.data/**", "./node_modules/@embedded-postgres/**", "./docs/**", "./tests/**"] },
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: "/(.*)", headers: [{ key: "Content-Security-Policy", value: csp }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }] }],
} satisfies NextConfig;
