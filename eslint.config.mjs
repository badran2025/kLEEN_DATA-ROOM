import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

export default [
  { ignores: ["next-env.d.ts", ".next/**", "node_modules/**", "data/**", "scripts/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Plain <a href="/api/..."> links are file downloads / OAuth redirects, not page navigation.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
];
