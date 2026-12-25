export interface Film {
	/** Identifies one viewing, so it is only ever handled once. */
	id: string;
	title: string;
	year: number | null;
	watched: string;
	rating: number | null;
	cover: string;
	link: string;
	review: string;
}

export type Shelf = "to-read" | "currently-reading" | "read";

export interface Book {
	/** The Goodreads book number. */
	id: string;
	title: string;
	author: string;
	shelf: Shelf;
	rating: number | null;
	cover: string;
	finished: string;
	pages: number | null;
	review: string;
}

export const STATUS: Record<Shelf, string> = {
	"to-read": "to read",
	"currently-reading": "reading",
	read: "read",
};

export const isShelf = (value: string): value is Shelf => Object.prototype.hasOwnProperty.call(STATUS, value);

/** An error whose message is written for the person using the plugin. */
export class SourceError extends Error {}
