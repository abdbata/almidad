// Downloads all 604 pages + chapter list into ./data so index.html works
// without the live API. Run once with Node 18+:  node download-pages.mjs
import { mkdir, writeFile, access } from "node:fs/promises";

const BASE = "https://api.qurancdn.com/api/qdc";
const Q = "language=en&words=true&translations=20" +
  "&word_fields=text_uthmani,line_number,page_number" +
  "&fields=text_uthmani,juz_number,hizb_number&per_page=50";

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise(r => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

await mkdir("data/pages", { recursive: true });
const ch = await get(`${BASE}/chapters?language=en`);
await writeFile("data/chapters.json", JSON.stringify({ chapters: ch.chapters }));

for (let p = 1; p <= 604; p++) {
  const out = `data/pages/${p}.json`;
  try { await access(out); continue; } catch {} // already downloaded
  const verses = [];
  for (let n = 1; n; ) {
    const d = await get(`${BASE}/verses/by_page/${p}?${Q}&page=${n}`);
    verses.push(...d.verses);
    n = d.pagination?.next_page;
  }
  await writeFile(out, JSON.stringify({ verses }));
  process.stdout.write(`\rpage ${p}/604`);
}
console.log("\ndone");
