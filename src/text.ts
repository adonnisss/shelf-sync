/** Small text helpers. Nothing here touches the vault or the network. */

export const clean = (value: unknown): string =>
	(typeof value === "string" ? value : "").replace(/\s+/g, " ").trim();

/** For comparing titles: ignores case, spaces, accents and punctuation. */
export const key = (value: string): string => {
	const plain = value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
	return plain.replace(/[^\p{L}\p{N}]+/gu, "") || plain.trim();
};

/** A name that is safe as a file name on every system. It can never contain a path. */
export function fileName(value: string): string {
	let name = clean(value.replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, " "));
	name = Array.from(name).slice(0, 120).join("").replace(/^[.\s]+|[.\s]+$/g, "");
	if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name = `${name}_`;
	return name || "Untitled";
}

/** "Design of Design, The: Essays from..." becomes "The Design of Design". */
export function shortTitle(value: string): string {
	const full = clean(value);
	const short = clean((full.split(/:\s/)[0] ?? full).replace(/\s*\([^)]*\)$/, "")) || full;
	const moved = short.match(/^(.*), (The|An?)$/);
	return moved ? `${moved[2]} ${moved[1]}` : short;
}

/** Only plain https links to the two sites' image servers are kept as covers. */
export function coverUrl(value: string | null | undefined): string {
	try {
		const url = new URL(value ?? "");
		const trusted = /(^|\.)(ltrbxd\.com|letterboxd\.com|gr-assets\.com|goodreads\.com|media-amazon\.com)$/;
		return url.protocol === "https:" && trusted.test(url.hostname) ? url.href : "";
	} catch {
		return "";
	}
}

/** Accepts 2026-12-25 and 2026/12/25, returns "" for anything else. */
export function isoDate(value: string | undefined): string {
	const m = clean(value).match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
	return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

/** A rating between 0.5 and 5, or null when there is none. */
export function stars(value: string | undefined): number | null {
	const n = Number(clean(value));
	return n > 0 && n <= 5 ? n : null;
}

/** Turns a bit of HTML into plain paragraphs. */
export function plainText(html: string): string {
	const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n"), "text/html");
	return (doc.body.textContent ?? "").split(/\n\s*\n/).map((p) => p.split("\n").map(clean).join("\n").trim()).filter(Boolean).join("\n\n");
}
