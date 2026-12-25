import { SourceError, type Book, type Shelf } from "./types.ts";
import { clean, coverUrl } from "./text.ts";

/** Accepts a profile link or the number in it. Returns "" when it is neither. */
export function goodreadsUser(input: string): string {
	const value = clean(input);
	return value.match(/^(?:(?:https?:\/\/)?(?:www\.)?goodreads\.com\/(?:user\/show|review\/list|author\/show)\/)?(\d{1,15})(?:$|[-/?#.])/i)?.[1] ?? "";
}

/**
 * Goodreads' own "show my books on my website" widget. It holds the newest 100 books of a shelf.
 * Goodreads caches the answer per widget number and ignores the shelf when it has one cached,
 * so every request needs a number that wasn't used before.
 */
export function shelfUrl(user: string, shelf: Shelf, widget: number): string {
	const query = new URLSearchParams({
		shelf, num_books: "100", sort: "date_added", order: "d",
		show_title: "1", show_author: "1", show_cover: "1", show_rating: "1",
		widget_id: String(widget),
	});
	return `https://www.goodreads.com/review/custom_widget/${encodeURIComponent(user)}?${query.toString()}`;
}

/** The widget is a script. It is only read as text here and never run. */
export function parseShelf(script: string, user: string, shelf: Shelf): Book[] {
	const code = script.match(/widget_code\s*=\s*'((?:[^'\\]|\\[\s\S])*)'/)?.[1];
	if (code === undefined || !code.includes("gr_custom_container")) {
		throw new SourceError("Goodreads didn't share this profile's books. Check the profile link, or import your export file if the profile is private.");
	}
	const html = code.replace(/\\([\s\S])/g, (_all, c: string) => (c === "n" ? "\n" : c));
	const doc = new DOMParser().parseFromString(html, "text/html");
	const heading = doc.querySelector("[class^='gr_custom_header'] a")?.getAttribute("href") ?? "";
	const answer = heading.match(/\/review\/list\/(\d+)[^?]*\?(?:.*&)?shelf=([^&]+)/);
	if (answer?.[1] !== user || answer[2] !== shelf) {
		throw new SourceError("Goodreads sent a different shelf than asked for. Nothing was changed, try again later.");
	}
	const books: Book[] = [];
	for (const box of Array.from(doc.querySelectorAll("[class^='gr_custom_each_container']"))) {
		const image = box.querySelector("[class^='gr_custom_book_container'] img");
		const source = image?.getAttribute("src") ?? "";
		const title = clean(box.querySelector("[class^='gr_custom_title']")?.textContent) || clean(image?.getAttribute("alt"));
		const review = box.querySelector("a[href*='/review/show/']")?.getAttribute("href")?.match(/\/review\/show\/(\d+)/)?.[1];
		// Books without a cover have no book number in the image, so the shelf entry's number is used.
		const id = source.match(/\/books\/[^/]+\/(\d+)\./)?.[1] ?? (review ? `review-${review}` : "");
		if (!title || !id) continue;
		let rating = 0;
		for (const star of Array.from(box.querySelectorAll("[class^='gr_custom_rating'] img"))) {
			const name = star.getAttribute("src") ?? "";
			if (/half/.test(name)) rating += 0.5;
			else if (/star_active/.test(name)) rating += 1;
		}
		books.push({
			id, title, shelf,
			author: clean(box.querySelector("[class^='gr_custom_author'] a")?.textContent),
			rating: rating || null,
			cover: /nophoto/.test(source) ? "" : coverUrl(source.replace(/\._S[XY]\d+_/, "._SX318_")),
			finished: "", pages: null, review: "",
		});
	}
	return books.reverse();
}

/** Joins the shelves, and refuses them when they can't all be true. */
export function joinShelves(shelves: Book[][]): Book[] {
	const books = shelves.flat();
	if (!books.length) {
		throw new SourceError("Goodreads shows no books on this profile. If it's private, import your export file instead.");
	}
	if (new Set(books.map((book) => book.id)).size !== books.length) {
		throw new SourceError("Goodreads put a book on two shelves at once. Nothing was changed, try again later.");
	}
	return books;
}
