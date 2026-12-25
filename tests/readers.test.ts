import "./setup.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { mergeFilms, parseCsv, readExport } from "../src/exports.ts";
import { goodreadsUser, joinShelves, parseShelf, shelfUrl } from "../src/goodreads.ts";
import { feedUrl, letterboxdUser, parseFeed } from "../src/letterboxd.ts";
import { coverUrl, fileName, isoDate, key, shortTitle, stars } from "../src/text.ts";
import { readZip } from "../src/zip.ts";

const item = (title: string, extra: string, body = "<p>Watched on Friday January 1, 2027.</p>") => `<item><title>x</title><link>https://letterboxd.com/someone/film/a-film/1/</link>
<guid isPermaLink="false">letterboxd-watch-${title.length}${extra.length}</guid>${title ? `<letterboxd:filmTitle>${title}</letterboxd:filmTitle>` : ""}${extra}
<description><![CDATA[ <p><img src="https://a.ltrbxd.com/poster.jpg?v=1"/></p> ${body} ]]></description></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss xmlns:letterboxd="https://letterboxd.com"><channel>${items.join("")}</channel></rss>`;

test("Letterboxd: reads films and skips lists", () => {
	const films = parseFeed(feed(
		item("Second &amp; Last", "<letterboxd:watchedDate>2027-01-02</letterboxd:watchedDate><letterboxd:filmYear>1999</letterboxd:filmYear><letterboxd:memberRating>3.5</letterboxd:memberRating>", "<p>Loved it.</p><p>Twice.</p>"),
		item("First", "<letterboxd:watchedDate>2027-01-01</letterboxd:watchedDate>"),
		item("", ""),
	));
	assert.deepEqual(films.map((f) => f.title), ["First", "Second & Last"]);
	assert.equal(films[1]?.rating, 3.5);
	assert.equal(films[1]?.review, "Loved it.\n\nTwice.");
	assert.equal(films[0]?.review, "");
	assert.equal(films[0]?.rating, null);
	assert.equal(films[0]?.link, "https://letterboxd.com/someone/film/a-film/");
	assert.equal(films[0]?.cover, "https://a.ltrbxd.com/poster.jpg?v=1");
});
test("Letterboxd: refuses anything that isn't the feed", () => {
	assert.throws(() => parseFeed("<html><body>Just a moment</body></html>"), /unexpected/);
	assert.throws(() => parseFeed(""), /unexpected/);
});
test("profiles: accepts names and links, rejects the rest", () => {
	for (const v of ["some_one", "@some_one", "https://letterboxd.com/some_one/", "letterboxd.com/some_one/films/"]) assert.equal(letterboxdUser(v), "some_one");
	for (const v of ["", "a b", "../x", "https://evil.example/some_one", "https://boxd.it/abc"]) assert.equal(letterboxdUser(v), "");
	for (const v of ["123", "https://www.goodreads.com/user/show/123-name", "goodreads.com/user/show/123?x=1", "123-name"]) assert.equal(goodreadsUser(v), "123");
	for (const v of ["", "name", "https://evil.example/user/show/123", "12x"]) assert.equal(goodreadsUser(v), "");
	assert.equal(new URL(feedUrl("a/../b")).host, "letterboxd.com");
	assert.equal(new URL(shelfUrl("1", "read", 5)).host, "www.goodreads.com");
});

const book = (id: string, title: string, author: string, on: number, half = false) => `<div class=\\"gr_custom_each_container_\\">\\n<div class=\\"gr_custom_book_container_\\"><a title=\\"t\\" href=\\"https://www.goodreads.com/review/show/9${id}?a=1\\"><img alt=\\"${title}\\" src=\\"https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1l/${id}._SY75_.jpg\\" /><\\/a><\\/div><div class=\\"gr_custom_rating_\\">${"<img src=\\\"https://s.gr-assets.com/images/layout/gr_flat_red_star_active.png\\\" />".repeat(on)}${half ? "<img src=\\\"https://s.gr-assets.com/images/layout/gr_flat_red_star_half.png\\\" />" : ""}<img src=\\"https://s.gr-assets.com/images/layout/gr_flat_red_star_inactive.png\\" /><\\/div><div class=\\"gr_custom_title_\\"><a href=\\"#\\">${title}<\\/a><\\/div><div class=\\"gr_custom_author_\\">by <a href=\\"#\\">${author}<\\/a><\\/div><\\/div>`;
const widget = (inner: string, user = "7", shelf = "read") => `  var widget_code = '  <div class=\\"gr_custom_container_\\"><h2 class=\\"gr_custom_header_\\"><a href=\\"https://www.goodreads.com/review/list/${user}-someone?shelf=${shelf}&amp;utm_medium=api\\">x<\\/a><\\/h2>${inner}<\\/div>\\n'\n  var widget_div = document.getElementById('gr_custom_widget_')\n`;

test("Goodreads: reads books, authors, stars and covers", () => {
	const books = parseShelf(widget(book("12", "It\\'s Here: A Tale", "Ann  Author", 4) + book("11", "Old &amp; New", "Bo", 0) + book("10", "Half", "Cy", 3, true)), "7", "read");
	assert.deepEqual(books.map((b) => [b.id, b.title, b.author, b.rating]), [["10", "Half", "Cy", 3.5], ["11", "Old & New", "Bo", null], ["12", "It's Here: A Tale", "Ann Author", 4]]);
	assert.match(books[0]?.cover ?? "", /\/10\._SX318_\.jpg$/);
	assert.deepEqual(parseShelf(widget(""), "7", "read"), []);
});
test("Goodreads: a private or wrong profile is an error, not an empty shelf", () => {
	assert.throws(() => parseShelf("var widget_code = '  This widget is not correct.'\n", "7", "read"), /private/);
	assert.throws(() => parseShelf("", "7", "read"), /private/);
});

test("exports: CSV with quotes, commas and line breaks", () => {
	assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\nz,\n'), [{ a: 'x, "y"', b: "1\n2" }, { a: "z", b: "" }]);
	assert.deepEqual(parseCsv(""), []);
});
test("exports: diary, watched and reviews become one film", () => {
	const head = "Date,Name,Year,Letterboxd URI";
	const all = [
		readExport("watched.csv", `${head}\n2026-01-01,A Film,2001,https://boxd.it/a\n2026-01-01,Undated,2002,https://boxd.it/b`),
		readExport("diary.csv", `${head},Rating,Rewatch,Tags,Watched Date\n2026-01-01,A Film,2001,https://boxd.it/c,3,,,2026-01-01\n2026-05-01,A Film,2001,https://boxd.it/d,4.5,Yes,,2026-05-01`),
		readExport("reviews.csv", `${head},Rating,Rewatch,Review,Tags,Watched Date\n2026-05-01,A Film,2001,https://boxd.it/d,4.5,Yes,"Even <i>better</i>.",,2026-05-01`),
	].flatMap((f) => f.films);
	const films = mergeFilms(all);
	assert.equal(films.length, 2);
	const film = films.find((f) => f.title === "A Film");
	assert.deepEqual([film?.watched, film?.rating, film?.review], ["2026-05-01", 4.5, "Even better."]);
	assert.throws(() => readExport("watchlist.csv", `${head}\n2026-01-01,Not Seen,2003,https://boxd.it/e`), /isn't a file/);
	assert.throws(() => readExport("bank.csv", "Date,Amount\n1,2"), /isn't a file/);
});
test("exports: Goodreads library", () => {
	const { books } = readExport("goodreads_library_export.csv", 'Book Id,Title,Author,My Rating,Number of Pages,Date Read,Exclusive Shelf,My Review\n5,"One, Two",Ann,0,120,2026/03/04,read,"Good<br/>book"\n6,Skip,Bo,5,1,,dnf,');
	assert.equal(books.length, 1);
	assert.deepEqual([books[0]?.rating, books[0]?.pages, books[0]?.finished, books[0]?.review], [null, 120, "2026-03-04", "Good\nbook"]);
});

function zip(files: Record<string, string>): ArrayBuffer {
	const parts: Buffer[] = [], index: Buffer[] = []; let at = 0;
	for (const [name, text] of Object.entries(files)) {
		const data = deflateRawSync(text), n = Buffer.from(name);
		const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
		const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(text.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
		parts.push(local, n, data); index.push(entry, n); at += 30 + n.length + data.length;
	}
	const dir = Buffer.concat(index), end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
	const all = Buffer.concat([...parts, dir, end]);
	return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer;
}
test("exports: ZIP reads top level CSV files only", async () => {
	const files = await readZip(zip({ "diary.csv": "a,b\n1,č", "deleted/diary.csv": "no", "likes/films.csv": "no", "readme.txt": "no", "../up.csv": "no" }));
	assert.deepEqual(files, [{ name: "diary.csv", text: "a,b\n1,č" }]);
	await assert.rejects(readZip(new ArrayBuffer(10)), /couldn't be opened/);
});

test("text: names are always safe file names", () => {
	assert.equal(fileName("../../.obsidian/plugins: x?"), "obsidian plugins x");
	assert.equal(fileName("CON"), "CON_");
	assert.equal(fileName("???"), "Untitled");
	assert.ok(Array.from(fileName("ž".repeat(500))).length <= 120);
	assert.equal(shortTitle("Design of Design, The: Essays"), "The Design of Design");
	assert.equal(shortTitle("A Book (Series, #1)"), "A Book");
	assert.equal(shortTitle("(500) Days"), "(500) Days");
	assert.equal(key("Čar & Bél!"), key("car  bel"));
	assert.notEqual(key("???"), key("!!!"));
});
test("text: only trusted cover links, sane dates and ratings", () => {
	assert.equal(coverUrl("https://evil.example/ltrbxd.com/x.jpg"), "");
	assert.equal(coverUrl("https://notltrbxd.com/x.jpg"), "");
	assert.equal(coverUrl("http://a.ltrbxd.com/x.jpg"), "");
	assert.equal(coverUrl("javascript:alert(1)"), "");
	assert.equal(isoDate("2026/01/02"), "2026-01-02");
	assert.equal(isoDate("soon"), "");
	assert.equal(stars("0"), null);
	assert.equal(stars("7"), null);
});

test("Goodreads: an answer for another shelf or person is refused", () => {
	assert.throws(() => parseShelf(widget(book("1", "A", "B", 0), "7", "to-read"), "7", "read"), /different shelf/);
	assert.throws(() => parseShelf(widget(book("1", "A", "B", 0), "77", "read"), "7", "read"), /different shelf/);
	assert.notEqual(shelfUrl("7", "read", 1), shelfUrl("7", "read", 2));
});

test("Goodreads: shelves that can't all be true are refused", () => {
	const read = parseShelf(widget(book("1", "A", "B", 0)), "7", "read");
	assert.equal(joinShelves([read, []]).length, 1);
	assert.throws(() => joinShelves([read, read]), /two shelves/);
	assert.throws(() => joinShelves([[], []]), /private/);
});
