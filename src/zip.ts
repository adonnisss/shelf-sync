import { SourceError } from "./types.ts";

const LIMIT = 50 * 1024 * 1024;

/** Reads the CSV files at the top level of a ZIP. Subfolders ("deleted", "orphaned", "likes"...) are left out. */
export async function readZip(buffer: ArrayBuffer): Promise<{ name: string; text: string }[]> {
	const view = new DataView(buffer);
	let end = view.byteLength - 22;
	while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new SourceError("That ZIP file couldn't be opened.");
	const files: { name: string; text: string }[] = [];
	let at = view.getUint32(end + 16, true);
	for (let n = view.getUint16(end + 10, true); n > 0; n--) {
		if (view.getUint32(at, true) !== 0x02014b50) throw new SourceError("That ZIP file looks damaged.");
		const method = view.getUint16(at + 10, true);
		const packed = view.getUint32(at + 20, true);
		const size = view.getUint32(at + 24, true);
		const nameLength = view.getUint16(at + 28, true);
		const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
		const local = view.getUint32(at + 42, true);
		at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		if (!/^[^/\\]+\.csv$/i.test(name)) continue;
		if (size > LIMIT) throw new SourceError(`"${name}" is too large to import.`);
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const data = new Uint8Array(buffer, start, packed);
		if (method === 0) files.push({ name, text: new TextDecoder().decode(data) });
		else if (method === 8) files.push({ name, text: await inflate(data) });
	}
	return files;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
	const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
	const decoder = new TextDecoder();
	let text = "", total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return text + decoder.decode();
		total += value.length;
		if (total > LIMIT) throw new SourceError("That export is too large to import.");
		text += decoder.decode(value, { stream: true });
	}
}
