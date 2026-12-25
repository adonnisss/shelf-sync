import { SourceError, isShelf, type Book, type Film } from "./types.ts";
import { clean, isoDate, key, plainText, stars } from "./text.ts";

type Row = Record<string, string>;
export interface Found { films: Film[]; books: Book[] }

/** Reads CSV, including quoted fields with commas, quotes and line breaks in them. */
export function parseCsv(text: string): Row[] {
	const rows: string[][] = [];
	let row: string[] = [], field = "", quoted = false;
	const source = text.replace(/^\uFEFF/, "");
	for (let i = 0; i < source.length; i++) {
		const c = source.charAt(i);
		if (quoted) {
			if (c !== '"') field += c;
			else if (source.charAt(i + 1) === '"') { field += '"'; i++; }
			else quoted = false;
		} else if (c === '"') quoted = true;
		else if (c === ",") { row.push(field); field = ""; }
		else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
		else if (c !== "\r") field += c;
	}
	if (field || row.length) { row.push(field); rows.push(row); }
	const head = (rows.shift() ?? []).map(clean);
	return rows.filter((r) => r.some((f) => f.trim()))
		.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i] ?? ""])));
}

const LETTERBOXD_FILES = ["watched.csv", "ratings.csv", "diary.csv", "reviews.csv"];

/** Works out what an export file is from its name and columns. */
export function readExport(name: string, text: string): Found {
	const rows = parseCsv(text);
	const first = rows[0];
	const file = name.toLowerCase().split("/").pop() ?? "";
	if (!first) return { films: [], books: [] };
	if ("Book Id" in first && "Exclusive Shelf" in first) return { films: [], books: rows.flatMap(toBook) };
	if ("Letterboxd URI" in first && "Name" in first) {
		// A watchlist has the same columns as watched films, so the name has to tell them apart.
		const known = LETTERBOXD_FILES.some((f) => file.replace(/[\s(_-]*\d+\)?(?=\.csv$)/, "") === f);
		if (known) return { films: rows.flatMap(toFilm), books: [] };
	}
	throw new SourceError(`"${name}" isn't a file this can import. Use the Letterboxd export or goodreads_library_export.csv.`);
}

function toFilm(row: Row): Film[] {
	const title = clean(row["Name"]);
	if (!title) return [];
	const year = Number(clean(row["Year"])) || null;
	const watched = isoDate(row["Watched Date"]);
	return [{
		id: `export-${key(title)}-${year ?? ""}-${watched}`,
		title, year, watched,
		rating: stars(row["Rating"]),
		cover: "",
		link: /^https:\/\/(boxd\.it|letterboxd\.com)\//.test(clean(row["Letterboxd URI"])) ? clean(row["Letterboxd URI"]) : "",
		review: plainText(row["Review"] ?? ""),
	}];
}

function toBook(row: Row): Book[] {
	const id = clean(row["Book Id"]);
	const title = clean(row["Title"]);
	const shelf = clean(row["Exclusive Shelf"]);
	if (!/^\d+$/.test(id) || !title || !isShelf(shelf)) return [];
	return [{
		id, title, shelf,
		author: clean(row["Author"]),
		rating: stars(row["My Rating"]),
		cover: "",
		finished: isoDate(row["Date Read"]),
		pages: Number(clean(row["Number of Pages"])) || null,
		review: plainText(row["My Review"] ?? ""),
	}];
}

/** One film can be in several export files. This makes one entry per film out of them. */
export function mergeFilms(films: Film[]): Film[] {
	const merged = new Map<string, Film>();
	for (const film of films) {
		const id = `${key(film.title)}-${film.year ?? ""}`;
		const old = merged.get(id);
		if (!old) { merged.set(id, { ...film }); continue; }
		const newer = film.watched > old.watched;
		if (newer) old.watched = film.watched;
		if (film.rating !== null && (newer || old.rating === null)) old.rating = film.rating;
		if (film.review && !old.review.includes(film.review)) old.review = [old.review, film.review].filter(Boolean).join("\n\n");
		old.link ||= film.link;
	}
	return Array.from(merged.values()).sort((a, b) => a.watched.localeCompare(b.watched));
}
