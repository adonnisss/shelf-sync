import { SourceError, type Film } from "./types.ts";
import { clean, coverUrl, isoDate, plainText, stars } from "./text.ts";

/** Accepts a username or a profile link. Returns "" when it is neither. */
export function letterboxdUser(input: string): string {
	const value = clean(input).replace(/^@/, "");
	const name = value.match(/^(?:https?:\/\/)?(?:www\.)?letterboxd\.com\/([^/?#]+)/i)?.[1] ?? value;
	return /^\w{2,30}$/.test(name) ? name : "";
}

export const feedUrl = (user: string): string => `https://letterboxd.com/${encodeURIComponent(user)}/rss/`;

/** Reads the public diary feed, oldest viewing first. Lists in the feed are skipped. */
export function parseFeed(text: string): Film[] {
	const xml = new DOMParser().parseFromString(text, "application/xml");
	if (!xml.querySelector("rss") || xml.querySelector("parsererror")) throw new SourceError("Letterboxd sent something unexpected. Try again later.");
	const films: Film[] = [];
	for (const item of Array.from(xml.querySelectorAll("item"))) {
		const raw = (tag: string) => Array.from(item.children).find((c) => c.localName === tag)?.textContent ?? "";
		const title = clean(raw("filmTitle"));
		const watched = isoDate(raw("watchedDate"));
		const id = clean(raw("guid"));
		if (!title || !watched || !id) continue;
		const html = raw("description");
		const image = new DOMParser().parseFromString(html, "text/html").querySelector("img")?.getAttribute("src");
		const review = plainText(html).split("\n\n")
			.filter((p) => !/^(Watched on \w+|This review may contain spoilers)/.test(p)).join("\n\n");
		films.push({
			id, title, watched, review,
			year: Number(clean(raw("filmYear"))) || null,
			rating: stars(raw("memberRating")),
			cover: coverUrl(image),
			link: clean(raw("link")).replace(/(\/film\/[^/]+)\/.*$/, "$1/"),
		});
	}
	return films.sort((a, b) => a.watched.localeCompare(b.watched));
}
