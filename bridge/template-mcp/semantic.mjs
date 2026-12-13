// Layer names by meaning, from two small vision models run locally through transformers.js (ONNX):
//   • Florence-2 base (onnx-community/Florence-2-base-ft) — object detection on the whole picture: a layer
//     that a detected box matches (IoU ≥ 0.5) takes its label ("hat", "person", "shoe");
//   • CLIP ViT-B/32 (Xenova/clip-vit-base-patch32) — each remaining layer's cut-out against a general
//     vocabulary of things and parts; named when the best label is clearly ahead.
// Models download once into ~/.premation-bridge/userData/models/hf and load once per process.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

let T = null, florence = null, clip = null;
async function lib() {
  if (!T) {
    T = await import('@huggingface/transformers');
    T.env.cacheDir = process.env.PREMATION_HF_CACHE || path.join(os.homedir(), '.premation-bridge', 'userData', 'models', 'hf');
  }
  return T;
}
async function florenceModel() {
  if (!florence) {
    const t = await lib(), id = 'onnx-community/Florence-2-base-ft';
    florence = Promise.all([t.Florence2ForConditionalGeneration.from_pretrained(id, { dtype: { embed_tokens: 'fp16', vision_encoder: 'fp16', encoder_model: 'q4', decoder_model_merged: 'q4' } }), t.AutoProcessor.from_pretrained(id)]);
  }
  return florence;
}
async function clipModel() {
  if (!clip) { const t = await lib(); clip = t.pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32'); }
  return clip;
}

export const VOCAB = ['hat', 'cap', 'helmet', 'hair', 'head', 'face', 'eye', 'eyes', 'mouth', 'nose', 'ear', 'beard', 'glasses', 'neck', 'body', 'shirt', 'jacket', 'coat', 'dress',
  'arm', 'hand', 'leg', 'foot', 'shoe', 'boot', 'wing', 'beak', 'tail', 'feet', 'paw', 'fur', 'person', 'man', 'woman', 'child', 'cat', 'dog', 'bird', 'penguin', 'animal',
  'tree', 'leaves', 'grass', 'flower', 'mountain', 'hill', 'water', 'sea', 'sky', 'cloud', 'sun', 'moon', 'star', 'ground', 'road', 'building', 'house', 'window', 'door', 'wall', 'floor',
  'table', 'chair', 'car', 'logo', 'text', 'letter', 'sign', 'poster', 'screen', 'shadow', 'highlight', 'outline', 'pattern', 'shape', 'background', 'globe', 'ball', 'box', 'bag', 'bottle', 'cup', 'microphone', 'headphones'];

const insideShare = (a, b) => { const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height); return (Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) / (a.width * a.height || 1); };
const iou = (a, b) => { const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height); const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0); return i / (a.width * a.height + b.width * b.height - i || 1); };

/** Detected objects (picture px) and a caption of the whole picture. */
export async function describePicture(file) {
  const t = await lib(), [model, proc] = await florenceModel(), image = await t.RawImage.read(file);
  const run = async (task) => { const inputs = await proc(image, proc.construct_prompts(task)); const ids = await model.generate({ ...inputs, max_new_tokens: 120 }); return proc.post_process_generation(proc.batch_decode(ids, { skip_special_tokens: false })[0], task, image.size)[task]; };
  const od = await run('<OD>'), caption = await run('<CAPTION>');
  // Name any box in context: Florence-2's region-to-category task (location tokens on a 0–999 grid).
  const region = async (b) => {
    const q = (v, s) => Math.max(0, Math.min(999, Math.round((v / s) * 999)));
    const loc = `<loc_${q(b.x, image.width)}><loc_${q(b.y, image.height)}><loc_${q(b.x + b.width, image.width)}><loc_${q(b.y + b.height, image.height)}>`;
    const inputs = await proc(image, proc.construct_prompts('<REGION_TO_CATEGORY>' + loc));
    const ids = await model.generate({ ...inputs, max_new_tokens: 20 });
    return proc.batch_decode(ids, { skip_special_tokens: true })[0].replace(/<loc_\d+>/g, '').trim();
  };
  // Text in the picture, with where it sits (OCR with regions).
  const ocr = await run('<OCR_WITH_REGION>');
  const texts = (ocr?.labels ?? []).map((t, i) => { const q = ocr.quad_boxes[i]; const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]]; return { text: t.replace(/<\/?s>/g, '').trim(), quad: q, bbox: { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) } }; }).filter((t) => t.text.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 && t.bbox.width >= 4 && t.bbox.height >= 4); // one letter is usually a shape (an eye, an O-mouth); a dot-sized box is noise
  return { caption, region, texts, objects: od.labels.map((label, i) => { const [x0, y0, x1, y1] = od.bboxes[i]; return { label, bbox: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }; }) };
}

/** Name `doc.layers` (from readLayers) by meaning, in place. Keeps the old name as `description`. */
// CLIP on a bare cut-out was wrong more often than right in the gallery tests ("neck" for fur patches): off by default.
export async function nameLayers(doc, outDir, { vocab = VOCAB, useClip = false, pic: given = null } = {}) {
  const pic = given ?? await describePicture(doc.file);
  const classify = useClip ? await clipModel() : null;
  const used = new Map();
  const frameArea = doc.width * doc.height;
  // First pass: layers that ARE a detected object (box match) — their depth anchors the part test below.
  const anchors = new Map();
  for (const l of doc.layers) { const m = pic.objects.map((o) => ({ o, v: iou(o.bbox, l.bbox) })).sort((p, q) => q.v - p.v)[0]; if (m && m.v >= 0.5 && l.depth != null) anchors.set(m.o, l.depth); }
  for (const l of doc.layers) {
    if (l.kind === 'background' || l.name === 'Background' || l.details || l.plane) continue; // planes keep their depth names
    let label = null, how = null, score = 0, partOf = null;
    const ranked = pic.objects.map((o) => ({ o, v: iou(o.bbox, l.bbox), inside: insideShare(l.bbox, o.bbox) })).sort((p, q) => q.v - p.v);
    if (ranked[0] && ranked[0].v >= 0.5) { label = ranked[0].o.label; how = 'florence-2'; score = ranked[0].v; }
    else {
      // A piece of a detected object (most of the layer inside its box): named as part of it.
      // A host is a real object (not the whole frame), and a piece of it sits at its depth (background inside its box does not).
      const host = ranked.filter((r) => r.inside >= 0.8 && r.o.bbox.width * r.o.bbox.height < 0.9 * frameArea && !(l.depth != null && anchors.has(r.o) && Math.abs(anchors.get(r.o) - l.depth) > 0.2)).sort((p, q) => p.o.bbox.width * p.o.bbox.height - q.o.bbox.width * q.o.bbox.height)[0];
      if (host) { partOf = host.o.label; how = 'florence-2 (inside)'; score = host.inside; }
    }
    if (!label && !partOf && useClip && l.png && fs.existsSync(path.join(outDir, l.png))) {
      const r = await classify(path.join(outDir, l.png), vocab.map((v) => `a picture of a ${v}`));
      const lead = r[0].score - (r[1]?.score ?? 0);
      if (r[0].score >= 0.5 && lead >= 0.25) { label = r[0].label.replace('a picture of a ', ''); how = 'clip'; score = r[0].score; }
    }
    if (partOf) {
      const old = l.name, cap2 = partOf[0].toUpperCase() + partOf.slice(1);
      let name = `${cap2} · ${old.replace(/^(\w[\w ]*?) (object|part)/, (m0, c) => c.toLowerCase())}`;
      used.set(name, (used.get(name) ?? 0) + 1); if (used.get(name) > 1) name += ` ${used.get(name)}`;
      l.description = l.description ?? old; l.name = name; l.partOf = partOf; l.labelledBy = how; l.labelScore = Math.round(score * 100) / 100;
      continue;
    }
    if (!label) continue;
    let name = label[0].toUpperCase() + label.slice(1);
    used.set(name, (used.get(name) ?? 0) + 1); if (used.get(name) > 1) name += ` ${used.get(name)}`;
    l.description = l.description ?? l.name;
    l.name = name; l.label = label; l.labelledBy = how; l.labelScore = Math.round(score * 100) / 100;
  }
  doc.caption = pic.caption; doc.objects = pic.objects; doc.texts = pic.texts;
  // parents point at names: keep them in step
  const byOld = new Map(doc.layers.map((l) => [l.description ?? l.name, l.name]));
  for (const l of doc.layers) { if (l.parent && byOld.has(l.parent)) l.parent = byOld.get(l.parent); if (l.holder && byOld.has(l.holder)) l.holder = byOld.get(l.holder); }
  return doc;
}
