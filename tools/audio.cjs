// Import ONLY the supplied recording set. Keep an independently verifiable provenance table.
const fs = require("fs"),
  path = require("path"),
  { createHash } = require("crypto"),
  assert = require("node:assert/strict");
const src = path.resolve(process.argv[2] || "output_audio"),
  pack = path.resolve(__dirname, "../public/packs/demon-wolf");
const text = fs.readFileSync(path.join(src, "声音清单.txt"), "utf8");
const models = {
  "005-火神": ["Fir_XiaoHuoMiao3_001"],
  "005-火神_陪伴阿布的样子": ["Fir_XiaoHuoMiao3Ar_001"],
  "131-恶魔狼": ["Dem_Daemo3_001", "Dem_EMoLangBo_001"],
  "469-冥古龙": ["Gho_MingLong3Ar_001"],
};
const bank = {},
  rows = [],
  unique = new Set();
fs.mkdirSync(path.join(pack, "audio"), { recursive: true });
for (const [name, ids] of Object.entries(models)) {
  const group = text.split("## " + name + "\n")[1] || text.split("## " + name + "\r\n")[1];
  assert(group, name);
  const entry = { voice: {}, sfx: {}, format: "wav", defaultPitch: 1 };
  for (const [k, folder] of [
    ["voice", "voice_叫声"],
    ["sfx", "sfx_动作音效"],
  ]) {
    const dir = path.join(src, name, folder);
    const part = group.split("### " + folder)[1].split(/\n##/)[0];
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".wav"));
    assert.equal(files.length, Number(part.match(/（(\d+)/)[1]));
    for (const f of files) {
      const clip = f.split("_")[0],
        b = fs.readFileSync(path.join(dir, f));
      assert(!entry[k][clip] && part.includes("- " + f + " | "), name + " " + k + " " + f);
      assert(
        b.toString("ascii", 0, 4) === "RIFF" &&
          b.toString("ascii", 8, 12) === "WAVE" &&
          b.readUInt32LE(24) === 44100 &&
          b.readUInt16LE(22) === 1 &&
          b.readUInt32LE(4) + 8 === b.length,
      );
      const hash = createHash("sha256").update(b).digest("hex"),
        rel = "audio/" + hash + ".wav";
      if (!unique.has(hash)) fs.writeFileSync(path.join(pack, rel), b);
      unique.add(hash);
      entry[k][clip] = rel;
      rows.push({ file: [name, folder, f].join("/"), clip, channel: k, bytes: b.length, sha256: hash });
    }
  }
  for (const id of ids) bank[id] = entry;
}
assert.equal(rows.length, text.split(/\n- /).length - 1);
for (const file of ["partners.json", "pet.manifest.json"]) {
  const out = path.join(pack, file),
    doc = JSON.parse(fs.readFileSync(out));
  for (const f of doc.forms || doc) f.audio = bank[f.id] || f.audio;
  fs.writeFileSync(out, JSON.stringify(doc, null, 2) + "\n");
}
fs.writeFileSync(path.join(pack, "recordings.json"), JSON.stringify(rows, null, 2));
console.log(
  "WAV sources",
  rows.length,
  "unique",
  unique.size,
  "same fire bank",
  JSON.stringify(bank.Fir_XiaoHuoMiao3_001) === JSON.stringify(bank.Fir_XiaoHuoMiao3Ar_001),
);
