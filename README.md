# Shelf Sync

Your Letterboxd films and Goodreads books as Obsidian notes. No account to connect, no password, no API key.

Every film or book gets its own small note with a cover, rating and status, so you can link to it from your own writing or show your shelf with [Bases](https://help.obsidian.md/bases).

```yaml
title: An Example
author: Some Writer
status: reading
rating: 4
cover: https://…
goodreads: "123"
```

## Start

1. Open **Settings → Shelf Sync**.
2. Fill in your Letterboxd username, your Goodreads profile link, or both.
3. Press **Sync**.

After that it syncs when Obsidian opens. You can change that to every 6 hours as well, or only when you ask. To sync by hand, use the bookshelf icon on the left, the **Sync films and books now** command, or the button in settings.

## What happens to your notes

- Notes are never deleted, moved or renamed. You can move them anywhere and they're still found.
- A rating, status or anything else you filled in yourself stays as you wrote it.
- A book's status changes when you move the book to another shelf on Goodreads.
- Watching a film again updates its date and rating.
- A note you delete stays deleted. **Bring back deleted notes** in settings undoes that.
- If a site is down or sends something odd, nothing is changed.

Sync goes one way. Nothing is ever sent back to Letterboxd or Goodreads.

## Private profiles and older films

Shelf Sync only sees what the sites show to everyone:

| | What is shared | For the rest |
|---|---|---|
| Letterboxd | About your last 50 diary entries | Import your export |
| Goodreads | The newest 100 books of each shelf, from public profiles | Import your export |

To import, download your export and choose the file in **Settings → Shelf Sync → Import an export file**.

- **Letterboxd:** Settings → Data → Export your data. Choose the ZIP as it is.
- **Goodreads:** My Books → Import and export → Export library. Choose the CSV.

The file is read on your device. Importing twice doesn't make duplicates.

## Privacy and network use

The plugin contacts two sites, and only when you filled in a profile for them:

- `letterboxd.com`, for the public feed of the username you entered
- `www.goodreads.com`, for the public shelf widget of the profile you entered

Covers are links to the image servers of Letterboxd and Goodreads (Amazon), so Obsidian loads them from there when it shows a cover.

The plugin looks through the notes in your vault for one reason: to find the film and book notes you already have, wherever you moved them. It reads their properties on your device.

There is no tracking, no server in between, and no other connection. Apart from those two profile names, nothing leaves your device. What the sites send is read as text and never run as code.

## Good to know

- Goodreads has no official way for apps to read books any more. If they change their widget, book sync can stop until the plugin is updated. The import keeps working.
- Goodreads doesn't share reading dates or reviews this way. The export has them.

Shelf Sync is not affiliated with Letterboxd, Goodreads or Amazon.

## Build it yourself

```sh
npm ci
npm test
npm run build
```

## License

[MIT](LICENSE)
