import { Notice, Plugin, normalizePath, requestUrl } from "obsidian";
import { readExport, mergeFilms, type Found } from "./exports.ts";
import { goodreadsUser, joinShelves, parseShelf, shelfUrl } from "./goodreads.ts";
import { feedUrl, letterboxdUser, parseFeed } from "./letterboxd.ts";
import { Library, readExtra, type Memory, type Result } from "./library.ts";
import { ConfirmImport, ShelfSyncSettingTab } from "./settings.ts";
import { SourceError, type Book, type Shelf } from "./types.ts";
import { readZip } from "./zip.ts";

export type When = "open" | "regularly" | "manual";

export interface Settings {
	letterboxd: string;
	goodreads: string;
	when: When;
	filmsFolder: string;
	booksFolder: string;
	extra: string;
}

interface Saved { settings: Settings; memory: Memory; lastSync: number }

const DEFAULTS: Settings = {
	letterboxd: "", goodreads: "", when: "open",
	filmsFolder: "Library/Films", booksFolder: "Library/Books", extra: "",
};
const MINUTE = 60 * 1000;
/** Opening Obsidian many times in a row shouldn't bother the two sites every time. */
const PAUSE = 5 * MINUTE;
const REGULARLY = 6 * 60 * MINUTE;

export default class ShelfSyncPlugin extends Plugin {
	settings: Settings = { ...DEFAULTS };
	memory: Memory = { films: {}, books: {} };
	lastSync = 0;
	private busy = false;

	async onload(): Promise<void> {
		await this.restore();
		this.addRibbonIcon("library", "Sync films and books", () => void this.sync(true));
		this.addCommand({ id: "sync", name: "Sync films and books now", callback: () => void this.sync(true) });
		this.addCommand({ id: "import", name: "Import from an export file", callback: () => this.pickFiles() });
		this.addSettingTab(new ShelfSyncSettingTab(this.app, this));
		this.app.workspace.onLayoutReady(() => {
			// Wait a moment so other sync tools can bring in notes from another device first.
			const timer = window.setTimeout(() => {
				if (this.settings.when !== "manual" && Date.now() - this.lastSync > PAUSE) void this.sync(false);
			}, 4000);
			this.register(() => window.clearTimeout(timer));
		});
		this.registerInterval(window.setInterval(() => {
			if (this.settings.when === "regularly" && Date.now() - this.lastSync > REGULARLY) void this.sync(false);
		}, 10 * MINUTE));
	}

	/** Called when another device changed this plugin's saved data. */
	async onExternalSettingsChange(): Promise<void> {
		if (!this.busy) await this.restore();
	}

	private async restore(): Promise<void> {
		const saved = (await this.loadData()) as Partial<Saved> | null;
		this.settings = { ...DEFAULTS, ...saved?.settings };
		this.memory = { films: { ...saved?.memory?.films }, books: { ...saved?.memory?.books } };
		this.lastSync = saved?.lastSync ?? 0;
	}

	async save(): Promise<void> {
		const data: Saved = { settings: this.settings, memory: this.memory, lastSync: this.lastSync };
		await this.saveData(data);
	}

	private library(): Library {
		const folder = (value: string, fallback: string) => normalizePath(value.trim() || fallback).replace(/^\.+\/|\/\.+(?=\/|$)/g, "");
		return new Library(this.app, {
			films: folder(this.settings.filmsFolder, DEFAULTS.filmsFolder),
			books: folder(this.settings.booksFolder, DEFAULTS.booksFolder),
		}, this.memory, readExtra(this.settings.extra) ?? {});
	}

	/** Checks both sites. Quiet unless something was added, or `loud` is set because someone asked for it. */
	async sync(loud: boolean): Promise<void> {
		const { letterboxd, goodreads } = this.settings;
		if (!letterboxd && !goodreads) {
			if (loud) new Notice("Add your Letterboxd or Goodreads profile in the Shelf Sync settings first.");
			return;
		}
		await this.exclusive(loud, async () => {
			const result: Result = { added: [], updated: 0 };
			const problems: string[] = [];
			await this.indexed();
			const library = this.library();
			let worked = false;
			for (const run of [
				async () => { if (letterboxd) { await library.addFilms(await this.fetchFilms(letterboxd), result); worked = true; } },
				async () => { if (goodreads) { await library.addBooks(await this.fetchBooks(goodreads), result); worked = true; } },
			]) {
				try { await run(); } catch (error) { problems.push(explain(error)); }
			}
			if (worked) this.lastSync = Date.now();
			await this.save();
			if ((loud && worked) || result.added.length) new Notice(summary(result));
			if (loud) for (const problem of problems) new Notice(problem, 10000);
		});
	}

	/** Existing notes are found through Obsidian's index, which can still be filling up in a large vault. */
	private async indexed(): Promise<void> {
		const { vault, metadataCache } = this.app;
		for (let tries = 0; tries < 60; tries++) {
			if (vault.getMarkdownFiles().every((file) => metadataCache.getFileCache(file))) return;
			await sleep(500);
		}
	}

	private async exclusive(loud: boolean, work: () => Promise<void>): Promise<void> {
		if (this.busy) {
			if (loud) new Notice("Already syncing.");
			return;
		}
		this.busy = true;
		try { await work(); } catch (error) { new Notice(explain(error), 10000); } finally { this.busy = false; }
	}

	private async fetchFilms(user: string) {
		const name = letterboxdUser(user);
		if (!name) throw new SourceError("That doesn't look like a Letterboxd username.");
		const text = await download(feedUrl(name), "Letterboxd");
		return parseFeed(text);
	}

	private async fetchBooks(user: string): Promise<Book[]> {
		const id = goodreadsUser(user);
		if (!id) throw new SourceError("That doesn't look like a Goodreads profile link.");
		const shelves: Book[][] = [];
		let widget = Date.now();
		// All shelves are read before anything is written, so a failure halfway changes nothing.
		for (const shelf of ["to-read", "currently-reading", "read"] satisfies Shelf[]) {
			shelves.push(parseShelf(await download(shelfUrl(id, shelf, widget++), "Goodreads"), id, shelf));
		}
		return joinShelves(shelves);
	}

	pickFiles(): void {
		// Settings can be in their own window, and a file picker only opens from the window that was clicked.
		const input = activeDocument.body.createEl("input", { type: "file", attr: { accept: ".csv,.zip", multiple: "true" } });
		input.hidden = true;
		input.addEventListener("change", () => { void this.readFiles(Array.from(input.files ?? [])); input.remove(); });
		input.addEventListener("cancel", () => input.remove());
		input.click();
	}

	private async readFiles(files: File[]): Promise<void> {
		const found: Found = { films: [], books: [] };
		try {
			for (const file of files) {
				const zipped = file.name.toLowerCase().endsWith(".zip");
				const parts = zipped ? await readZip(await file.arrayBuffer()) : [{ name: file.name, text: await file.text() }];
				let used = false;
				for (const part of parts) {
					try {
						const { films, books } = readExport(part.name, part.text);
						found.films.push(...films);
						found.books.push(...books);
						used = true;
					} catch (error) {
						if (!zipped) throw error; // An export ZIP also holds files that aren't about films seen.
					}
				}
				if (!used) throw new SourceError(`Nothing to import in "${file.name}".`);
			}
		} catch (error) {
			new Notice(explain(error), 10000);
			return;
		}
		const films = mergeFilms(found.films);
		if (!films.length && !found.books.length) {
			new Notice("There was nothing to import.");
			return;
		}
		new ConfirmImport(this.app, films.length, found.books.length, () => void this.exclusive(true, async () => {
			const result: Result = { added: [], updated: 0 };
			await this.indexed();
			const library = this.library();
			try {
				await library.addFilms(films, result);
				await library.addBooks(found.books, result);
			} finally {
				await this.save();
			}
			new Notice(summary(result));
		})).open();
	}

	/** Lets notes that were deleted come back on the next sync. */
	async forget(): Promise<void> {
		this.memory = { films: {}, books: {} };
		await this.save();
	}
}

async function download(url: string, site: string): Promise<string> {
	let response;
	try {
		response = await requestUrl({ url, throw: false });
	} catch {
		throw new SourceError(`Couldn't reach ${site}. Are you online?`);
	}
	if (response.status === 404) throw new SourceError(`${site} doesn't know that profile, or it's private.`);
	if (response.status !== 200) throw new SourceError(`${site} isn't answering right now. Nothing was changed, try again later.`);
	return response.text;
}

function explain(error: unknown): string {
	if (error instanceof SourceError) return error.message;
	console.error("Shelf Sync", error);
	return "Something went wrong while syncing. Your notes are safe.";
}

function summary({ added, updated }: Result): string {
	const parts: string[] = [];
	if (added.length === 1) parts.push(`Added ${added[0]}`);
	else if (added.length) parts.push(`Added ${added.length} notes`);
	if (updated) parts.push(`${parts.length ? "updated" : "Updated"} ${updated}`);
	return parts.length ? `${parts.join(", ")}.` : "Everything is up to date.";
}
