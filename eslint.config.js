const js = require("@eslint/js");
const globals = require("globals");

const unused = ["error", { argsIgnorePattern: "^_|^(req|res|next|e)$", caughtErrors: "none", ignoreRestSiblings: true }];
const rules = {
    "no-unused-vars": unused,
    "no-empty": ["error", { allowEmptyCatch: true }],
    "no-useless-assignment": "off",
    "preserve-caught-error": "off",
    "prefer-const": "error",
    "no-var": "error"
};

module.exports = [
    { ignores: ["node_modules/", "public/vendor/", "public/js/*.bundle.js", "backups/", "exports/", "weekly_review/"] },
    js.configs.recommended,
    { files: ["**/*.js"], languageOptions: { ecmaVersion: 2024, sourceType: "commonjs", globals: globals.node }, rules },
    {
        files: ["public/js/**/*.js"],
        languageOptions: {
            sourceType: "module",
            globals: { ...globals.browser, lucide: "readonly", Sortable: "readonly", YT: "readonly" }
        }
    },
    { files: ["public/sw.js"], languageOptions: { sourceType: "script", globals: globals.serviceworker } },
    // Puppeteer callbacks run in the page, so tests see both worlds.
    {
        files: ["test/**/*.js"],
        languageOptions: { globals: { ...globals.node, ...globals.browser, lucide: "readonly", axe: "readonly" } }
    }
];
