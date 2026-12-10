import type { NextConfig } from "next";
import { resolve } from "node:path";

const inlineAsset = /^\?url&inline$/;

const nextConfig: NextConfig = {
  webpack(config, { webpack }) {
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^cloudflare:workers$/, resolve("lib/vercel-env.ts")),
      new webpack.NormalModuleReplacementPlugin(/^\.\/docx\/signed-template$/, resolve("app/pengajuan/surat/docx/signed-template.vercel.ts")),
    );
    for (const rule of config.module.rules) {
      if (rule?.type === "asset/resource" || (typeof rule?.loader === "string" && rule.loader.includes("next-image-loader"))) {
        rule.resourceQuery = { and: [rule.resourceQuery ?? {}, { not: [inlineAsset] }] };
      }
    }
    config.module.rules.push({ resourceQuery: inlineAsset, type: "javascript/auto", use: resolve("scripts/inline-vercel-asset.cjs") });
    return config;
  },
  async headers() {
    const noStore = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];
    return ["/pengajuan", "/masuk", "/atur-sandi", "/keluar"].flatMap((route) => [
      { source: route, headers: [...noStore, { key: "Referrer-Policy", value: "same-origin" }] },
      { source: route + "/:path+", headers: [...noStore, { key: "Referrer-Policy", value: "no-referrer" }] },
    ]);
  },
};

export default nextConfig;
