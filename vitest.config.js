import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/test_frontend.js"],
    globals: true,
  },
});
