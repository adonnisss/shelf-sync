import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";
import { globalIgnores, defineConfig } from "eslint/config";

export default defineConfig(
	globalIgnores(["node_modules", "main.js", "tests", "esbuild.config.mjs", "versions.json", "package.json", "package-lock.json", "tsconfig.json"]),
	{
		languageOptions: {
			globals: { ...globals.browser },
			parserOptions: {
				projectService: { allowDefaultProject: ["eslint.config.mts", "manifest.json"] },
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: [".json"],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		files: ["src/**/*.ts"],
		rules: { "obsidianmd/ui/sentence-case": ["warn", { brands: ["Letterboxd", "Goodreads", "Shelf Sync", "Obsidian"], ignoreWords: ["topics"] }] },
	},
);
