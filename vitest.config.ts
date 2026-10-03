import { defineConfig } from "vitest/config";
import path from "node:path";
const root = import.meta.dirname;
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@qsl/core/portable",
        replacement: path.join(root, "packages/qsl-core/src/portable.ts"),
      },
      {
        find: "@qsl/core/source",
        replacement: path.join(root, "packages/qsl-core/src/source.ts"),
      },
      {
        find: "@qsl/core/expressions",
        replacement: path.join(root, "packages/qsl-core/src/expressions.ts"),
      },
      {
        find: "@qsl/core/contracts",
        replacement: path.join(root, "packages/qsl-core/src/contracts.ts"),
      },
    ],
  },
  test: { include: ["packages/**/*.test.ts"], testTimeout: 30000 },
});
