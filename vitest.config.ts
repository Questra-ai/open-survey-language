import { defineConfig } from "vitest/config";
import path from "node:path";
const root = import.meta.dirname;
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@osl/core/portable",
        replacement: path.join(root, "packages/osl-core/src/portable.ts"),
      },
      {
        find: "@osl/core/source",
        replacement: path.join(root, "packages/osl-core/src/source.ts"),
      },
      {
        find: "@osl/core/expressions",
        replacement: path.join(root, "packages/osl-core/src/expressions.ts"),
      },
      {
        find: "@osl/core/contracts",
        replacement: path.join(root, "packages/osl-core/src/contracts.ts"),
      },
    ],
  },
  test: { include: ["packages/**/*.test.ts"], testTimeout: 30000 },
});
