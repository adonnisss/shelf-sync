import esbuild from "esbuild";

// Not minified on purpose, so anyone can read exactly what they install.
await esbuild.build({
	entryPoints: ["src/main.ts"],
	outfile: "main.js",
	bundle: true,
	external: ["obsidian"],
	format: "cjs",
	target: "es2021",
	charset: "utf8",
	legalComments: "none",
	logLevel: "info",
});
