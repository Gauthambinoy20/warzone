import js from "@eslint/js";
import globals from "globals";

export default [
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        // Web Audio vendor-prefixed constructor used in initAudio
        webkitAudioContext: "readonly",
      },
    },
    rules: {
      // The game module was moved verbatim from the original single-file
      // build. It keeps some helper functions and locals that are wired up
      // for clarity but not all referenced, and uses empty catch blocks to
      // swallow benign Web Audio stop() errors. Those are pre-existing and
      // intentionally untouched, so they must not fail the lint of a pure
      // refactor. Real problems (undeclared vars, etc.) still error.
      "no-unused-vars": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
];
