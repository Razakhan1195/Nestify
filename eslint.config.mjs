import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // These Node scripts and Expo plugins intentionally use the CommonJS module format.
    files: ["scripts/qa/*.cjs", "apps/mobile/scripts/*.cjs", "apps/mobile/plugins/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated render bundles and historical evidence are not application source.
    "docs/qa/**",
    "docs/checkpoints/**",
  ]),
]);

export default eslintConfig;
