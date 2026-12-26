import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
      "eslint.config.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      complexity: ["error", 10],
      "max-lines": ["error", { max: 400, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": [
        "error",
        { max: 40, skipBlankLines: true, skipComments: true },
      ],
      "no-empty": ["error", { allowEmptyCatch: false }],
      "@typescript-eslint/ban-ts-comment": "error",
    },
  },
  {
    files: ["src/dashboard/ui/assets/dashboard.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: false,
      },
      globals: {
        Date: "readonly",
        EventSource: "readonly",
        HTMLCanvasElement: "readonly",
        JSON: "readonly",
        Math: "readonly",
        Number: "readonly",
        document: "readonly",
        fetch: "readonly",
        location: "readonly",
        window: "readonly",
      },
    },
  },
);
