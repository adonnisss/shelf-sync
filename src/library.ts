import { TFile, normalizePath, parseYaml, stringifyYaml, type App, type FrontMatterCache } from "obsidian";
import { STATUS, isShelf, type Book, type Film } from "./types.ts";
import { clean, fileName, key, shortTitle } from "./text.ts";

export interface Memory {
	/** Viewings and films that were already handled. */
	films: Record<string, 1>;
	/** Goodreads book number, then the shelf and rating it had last time, like "read|4". */
	books: Record<string, string>;
}

export interface Folders { films: string; books: string }
export interface Result { added: string[]; updated: number }
type Properties = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");
const empty = (value: unknown): boolean => value === null || value === undefined || value === "";

/** Reads the "extra properties" setting. Returns null when it isn't a valid list of properties. */
export function readExtra(source: string): Properties | null {
	if (!source.trim()) return {};
	try {
		const value: unknown = parseYaml(source);
		return value !== null && typeof value === "object" && !Array.isArray(value) ? { ...value } : null;
	} catch {
		return null;
	}
}

/**
 * Finds, creates and updates notes. It never deletes or moves one, and it only ever
 * writes the few properties named below plus reviews that aren't in the note yet.
 */
export class Library {
	private byLink = new Map<string, TFile>();
	private byBook = new Map<string, TFile>();
	private byFilmTitle = new Map<string, TFile>();
	private byBookTitle = new Map<string, TFile[]>();
	/** Own record of what notes hold, because Obsidian's index lags behind notes written a moment ago. */
	private known = new Map<TFile, Properties>();

	constructor(private app: App, private folders: Folders, private memory: Memory, private extra: Properties) {
		for (const file of app.vault.getMarkdownFiles()) {
			const fm = app.metadataCache.getFileCache(file)?.frontmatter;
			if (fm) this.remember(file, fm);
		}
	}

	private remember(file: TFile, fm: FrontMatterCache | Properties): void {
		const p: Properties = { ...fm };
		this.known.set(file, p);
		if (p["letterboxd"]) this.byLink.set(text(p["letterboxd"]), file);
		if (p["goodreads"]) this.byBook.set(text(p["goodreads"]), file);
		const title = text(p["title"]);
		if (!title) return;
		if (p["letterboxd"] || file.path.startsWith(`${this.folders.films}/`)) this.byFilmTitle.set(`${key(title)}-${text(p["year"])}`, file);
		if (file.path.startsWith(`${this.folders.books}/`)) {
			const k = key(shortTitle(title));
			this.byBookTitle.set(k, [...(this.byBookTitle.get(k) ?? []), file]);
		}
	}

	async addFilms(films: Film[], result: Result): Promise<void> {
		for (const film of films) {
			if (this.memory.films[film.id]) continue;
			const name = `${key(film.title)}-${film.year ?? ""}`;
			const file = (film.link && this.byLink.get(film.link)) || this.byFilmTitle.get(name);
			if (file) {
				if (await this.updateFilm(file, film)) result.updated++;
			} else if (!this.memory.films[`film-${name}`]) { // Handled before but gone means it was deleted on purpose.
				await this.create(this.folders.films, film.year ? `${film.title} (${film.year})` : film.title, {
					title: film.title,
					year: film.year,
					watched: film.watched || null,
					rating: film.rating,
				}, { cover: film.cover || null, letterboxd: film.link || null }, film.review);
				result.added.push(film.title);
			}
			this.memory.films[film.id] = 1;
			this.memory.films[`film-${name}`] = 1;
		}
	}

	private async updateFilm(file: TFile, film: Film): Promise<boolean> {
		let changed = false;
		await this.app.fileManager.processFrontMatter(file, (fm: Properties) => {
			const newer = film.watched > text(fm["watched"]);
			const set = (name: string, value: unknown) => { fm[name] = value; changed = true; };
			if (newer) set("watched", film.watched);
			if (film.rating !== null && (newer || empty(fm["rating"])) && fm["rating"] !== film.rating) set("rating", film.rating);
			if (film.cover && empty(fm["cover"])) set("cover", film.cover);
			if (film.link && empty(fm["letterboxd"])) set("letterboxd", film.link);
		});
		return (await this.addReview(file, film.review)) || changed;
	}

	async addBooks(books: Book[], result: Result): Promise<void> {
		for (const book of books) {
			const state = book.rating === null ? book.shelf : `${book.shelf}|${book.rating}`;
			const before = this.memory.books[book.id];
			const file = this.findBook(book);
			// Known, and the note is gone: it was deleted on purpose, so it stays gone.
			if (before !== undefined && !file) { this.memory.books[book.id] = state; continue; }
			if (file) {
				if (before !== state || book.finished || book.pages || book.review) {
					if (await this.updateBook(file, book, before)) result.updated++;
				}
			} else {
				const title = shortTitle(book.title);
				await this.create(this.folders.books, book.author ? `${title} - ${book.author}` : title, {
					title,
					author: book.author || null,
					status: STATUS[book.shelf],
					rating: book.rating,
					...(book.pages ? { pages: book.pages } : {}),
					...(book.finished ? { finished: book.finished } : {}),
				}, { cover: book.cover || null, goodreads: book.id }, book.review);
				result.added.push(title);
			}
			this.memory.books[book.id] = state;
		}
	}

	private findBook(book: Book): TFile | undefined {
		const known = this.byBook.get(book.id);
		if (known) return known;
		return this.byBookTitle.get(key(shortTitle(book.title)))?.find((file) => {
			const fm = this.known.get(file) ?? {};
			const author = key(text(fm["author"]));
			return empty(fm["goodreads"]) && (!author || !book.author || author === key(book.author));
		});
	}

	private async updateBook(file: TFile, book: Book, before: string | undefined): Promise<boolean> {
		const oldShelf = before?.split("|")[0] ?? "";
		let changed = false;
		await this.app.fileManager.processFrontMatter(file, (fm: Properties) => {
			const set = (name: string, value: unknown) => { if (fm[name] !== value) { fm[name] = value; changed = true; } };
			// A status only follows Goodreads when the book really moved there, so your own edits stay.
			const moved = isShelf(oldShelf) && oldShelf !== book.shelf;
			if (moved || empty(fm["status"])) set("status", STATUS[book.shelf]);
			for (const [name, value] of Object.entries({
				author: book.author, rating: book.rating, pages: book.pages,
				finished: book.finished, cover: book.cover, goodreads: book.id,
			})) if (value && empty(fm[name])) set(name, value);
			this.known.set(file, { ...fm });
		});
		this.byBook.set(book.id, file);
		return (await this.addReview(file, book.review)) || changed;
	}

	private async addReview(file: TFile, review: string): Promise<boolean> {
		if (!review) return false;
		let added = false;
		await this.app.vault.process(file, (content) => {
			if (clean(content).includes(clean(review))) return content;
			added = true;
			return `${content.trimEnd()}\n\n${review}\n`;
		});
		return added;
	}

	private async create(folder: string, name: string, first: Properties, last: Properties, body: string): Promise<void> {
		const properties: Properties = { ...first };
		for (const [name, value] of Object.entries(this.extra)) if (!(name in first) && !(name in last)) properties[name] = value;
		Object.assign(properties, last);
		await this.ensureFolder(folder);
		const base = `${folder}/${fileName(name)}`;
		let path = normalizePath(`${base}.md`);
		for (let n = 2; await this.app.vault.adapter.exists(path); n++) path = normalizePath(`${base} ${n}.md`);
		const file = await this.app.vault.create(path, `---\n${stringifyYaml(properties)}---\n${body ? `${body}\n` : ""}`);
		this.remember(file, properties);
	}

	private async ensureFolder(folder: string): Promise<void> {
		let path = "";
		for (const part of folder.split("/")) {
			path = path ? `${path}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(path) && !(await this.app.vault.adapter.exists(path))) await this.app.vault.createFolder(path);
		}
	}
}
