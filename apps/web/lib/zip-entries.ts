// ZIP의 목차를 읽는다. 그림이 든 ZIP(lib/screen-files.ts)과 PPTX(lib/pptx-parts.ts)가 함께 쓴다. 내용은 풀지 않는다.

export type ZipEntry = {
  path: string;
  flags: number;
  /** 0 = 누르지 않음, 8 = deflate. */ method: number;
  packedSize: number;
  size: number;
  /** 파일 안에서 이 항목이 시작하는 자리. */ headAt: number;
  /** 목차에 적힌 그대로. */ record: Uint8Array<ArrayBuffer>;
};

function entryName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder().decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("euc-kr").decode(bytes); }
}

/** listAt = 목차가 시작하는 자리(내용이 끝나는 자리). ZIP이 아니거나 망가졌으면 null. */
export async function zipEntries(zip: Blob): Promise<{ entries: ZipEntry[]; listAt: number } | null> {
  const tailAt = Math.max(0, zip.size - 65557);
  const tail = new DataView(await zip.slice(tailAt).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) return null;
  const [count, listSize, listAt] = [tail.getUint16(end + 10, true), tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  if (listAt + listSize > zip.size) return null;
  const list = new DataView(await zip.slice(listAt, listAt + listSize).arrayBuffer());
  const entries: ZipEntry[] = [];
  for (let at = 0; entries.length < count && at + 46 <= list.byteLength;) {
    if (list.getUint32(at, true) !== 0x02014b50) return null;
    const nameSize = list.getUint16(at + 28, true);
    const next = at + 46 + nameSize + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
    const flags = list.getUint16(at + 8, true);
    entries.push({
      path: entryName(new Uint8Array(list.buffer, at + 46, nameSize), (flags & 0x800) !== 0),
      flags, method: list.getUint16(at + 10, true), packedSize: list.getUint32(at + 20, true), size: list.getUint32(at + 24, true),
      headAt: list.getUint32(at + 42, true), record: new Uint8Array(list.buffer.slice(at, next)),
    });
    at = next;
  }
  return { entries, listAt };
}

/** 몇 가지를 뺀 ZIP. 남는 것은 눌러 담긴 그대로 옮긴다: 풀지 않아서 수백 MB도 금방이고, 뺀 것은 메모리에 올리지도 않는다. */
export async function zipWithout(zip: Blob, drop: (path: string) => boolean): Promise<Blob> {
  const found = await zipEntries(zip);
  // 4GB가 넘는 파일의 꼴(ZIP64)은 자리를 다른 곳에 적는다. 그대로 둔다.
  if (!found?.entries.some((entry) => drop(entry.path)) || found.entries.some((entry) => entry.headAt >= found.listAt)) return zip;
  const places = found.entries.map((entry) => entry.headAt).sort((a, b) => a - b);
  const endOf = new Map(places.map((place, index) => [place, places[index + 1] ?? found.listAt]));
  const body: Blob[] = [];
  const list: Uint8Array<ArrayBuffer>[] = [];
  let [bodySize, listSize] = [0, 0];
  for (const { path, headAt, record } of found.entries) {
    if (drop(path)) continue;
    const part = zip.slice(headAt, endOf.get(headAt));
    new DataView(record.buffer).setUint32(42, bodySize, true);
    body.push(part);
    list.push(record);
    bodySize += part.size;
    listSize += record.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, list.length, true);
  end.setUint16(10, list.length, true);
  end.setUint32(12, listSize, true);
  end.setUint32(16, bodySize, true);
  return new Blob([...body, ...list, end.buffer]);
}
