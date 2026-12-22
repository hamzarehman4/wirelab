// ESLint: Next.js and React rules (core web vitals). Run with `npm run lint`.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", "node_modules/**", "public/**", "test/fixtures/**", "services/compile/node_modules/**"] },
  ...compat.extends("next/core-web-vitals")
];

export default config;
