import { Modal, Notice, PluginSettingTab, Setting, debounce, type App, type SettingDefinitionItem, type SettingGroupItem } from "obsidian";
import { goodreadsUser } from "./goodreads.ts";
import { letterboxdUser } from "./letterboxd.ts";
import { readExtra } from "./library.ts";
import type ShelfSyncPlugin from "./main.ts";
import type { When } from "./main.ts";

export class ShelfSyncSettingTab extends PluginSettingTab {
	icon = "library";
	private saveSoon = debounce(() => void this.plugin.save(), 400, true);

	constructor(app: App, private plugin: ShelfSyncPlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const { plugin } = this;
		const { settings } = plugin;

		const profile = (name: string, desc: string, placeholder: string, id: "letterboxd" | "goodreads", read: (v: string) => string): SettingDefinitionItem => ({
			name, desc,
			render: (setting) => {
				setting.addText((input) => input.setPlaceholder(placeholder).setValue(settings[id]).onChange((value) => {
					const wrong = value.trim() !== "" && !read(value);
					setting.setDesc(wrong ? "That doesn't look right yet." : desc);
					settings[id] = wrong ? "" : read(value);
					this.saveSoon();
				}));
			},
		});
		const folder = (name: string, id: "filmsFolder" | "booksFolder", placeholder: string): SettingDefinitionItem => ({
			name,
			render: (setting) => {
				setting.addText((input) => input.setPlaceholder(placeholder).setValue(settings[id])
					.onChange((value) => { settings[id] = value.trim(); this.saveSoon(); }));
			},
		});
		const extra = "Added to every new note, one per line. For example \"topics: []\".";

		return [
			profile("Letterboxd", "Your username or profile link. Leave empty to turn off.", "Username", "letterboxd", letterboxdUser),
			profile("Goodreads", "Your profile link. The profile has to be public. Leave empty to turn off.", "Profile link", "goodreads", goodreadsUser),
			{
				name: "Sync", desc: "When to look for new films and books.",
				render: (setting) => {
					setting.addDropdown((menu) => menu
						.addOptions({ open: "When Obsidian opens", regularly: "When it opens and every 6 hours", manual: "Only when I ask" } satisfies Record<When, string>)
						.setValue(settings.when)
						.onChange((value) => { settings.when = value as When; this.saveSoon(); }));
				},
			},
			{
				name: "Sync now",
				desc: plugin.lastSync ? `Last synced ${new Date(plugin.lastSync).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.` : "Not synced yet.",
				render: (setting) => {
					setting.addButton((button) => button.setButtonText("Sync").setCta().onClick(async () => {
						button.setDisabled(true);
						await plugin.sync(true);
						this.update();
					}));
				},
			},
			{
				type: "group", heading: "Notes",
				items: [
					folder("Films folder", "filmsFolder", "Library/Films"),
					folder("Books folder", "booksFolder", "Library/Books"),
					{
						name: "Extra properties", desc: extra,
						render: (setting) => {
							setting.addTextArea((input) => input.setPlaceholder("topics: []").setValue(settings.extra).onChange((value) => {
								const good = readExtra(value) !== null;
								setting.setDesc(good ? extra : "Write each one as \"name: value\".");
								if (good) { settings.extra = value; this.saveSoon(); }
							}));
						},
					},
				] as SettingGroupItem[],
			},
			{
				type: "group", heading: "More",
				items: [
					{
						name: "Import an export file",
						desc: "For private profiles, and for everything older than the sites share. Works with the Letterboxd export and the Goodreads library export. The file is read on this device and isn't sent anywhere.",
						render: (setting) => { setting.addButton((button) => button.setButtonText("Choose file").onClick(() => plugin.pickFiles())); },
					},
					{
						name: "Bring back deleted notes",
						desc: "Notes you delete stay deleted. This lets them be added again on the next sync.",
						render: (setting) => {
							setting.addButton((button) => button.setButtonText("Allow").onClick(async () => {
								await plugin.forget();
								new Notice("Deleted films and books can come back on the next sync.");
							}));
						},
					},
				],
			},
		];
	}
}

/** Says how much is coming before a possibly large import starts. */
export class ConfirmImport extends Modal {
	constructor(app: App, private films: number, private books: number, private go: () => void) {
		super(app);
	}

	onOpen(): void {
		const count = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? "" : "s"}`] : []);
		this.setTitle("Import these?");
		this.contentEl.createEl("p", { text: `Found ${[...count(this.films, "film"), ...count(this.books, "book")].join(" and ")}. New ones get their own note. Notes you already have are only filled in, never replaced.` });
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((button) => button.setButtonText("Import").setCta().onClick(() => { this.close(); this.go(); }));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
