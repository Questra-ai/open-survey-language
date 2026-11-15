import { defineConfig } from "vitest/config";
import path from "node:path";
const root = import.meta.dirname;
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@questra-ai/osl-core/portable",
        replacement: path.join(root, "packages/osl-core/src/portable.ts"),
      },
      {
        find: "@questra-ai/osl-core/source",
        replacement: path.join(root, "packages/osl-core/src/source.ts"),
      },
      {
        find: "@questra-ai/osl-core/expressions",
        replacement: path.join(root, "packages/osl-core/src/expressions.ts"),
      },
      {
        find: "@questra-ai/osl-core/contracts",
        replacement: path.join(root, "packages/osl-core/src/contracts.ts"),
      },
    ],
  },
  test: { include: ["packages/**/*.test.ts"], testTimeout: 30000 },
});
