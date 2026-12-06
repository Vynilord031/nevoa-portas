import {
  OBR, buildPath, buildEffect, buildShape, buildLight, buildWall,
  ID, DOOR_KEY, SRC_KEY, SETTINGS_KEY, CHANNEL, CHANNEL_REPLY, VIEW_KEY, isFogWall,
  normSettings, normSrc, normDoor, doorTarget, halfExtent, reachDistance, reachUnits, getScale, toPx, DEFAULT_SCALE,
  revealsFor, ownedBy, DOORS_KEY, DOOR_LIVE, SEL_DOOR, doorEndsOf, editDoors, setDoor, newDoorId,
  wallSegments, doorEnds, cutByDoors, chainSegments, doorPanel, doorPanels, ease, distToSeg,
  DOOR_COLORS, isSwingLike, PARTY, FOG_TOOL,
  seedOf, flashOrigin, hexToVec3, SKSL_LIGHT, segUniforms, tokUniforms, NTOK, NTP, NSEG, ANIM_CODE,
  AIM_LIVE, blockedMoveC, GROUPS_KEY, CTRL_KEY, normCtrl, normGroup, srcLit, blinkState, doorGroup, toggleGroup, isMine, fixCtrlImage,
} from "./shared.js?v=301";
import { setupTools, setupMenus, resetTools } from "./tools.js?v=301";
import { setupExplore, exploreGeoChanged, exploreFx } from "./explore.js?v=301";
import { SKSL_WORLD, worldUniforms, NSW, NOCC, NL, NVX } from "./world.js?v=301";

// ======================================================================
// Estado local. A névoa é a do próprio Owlbear. A extensão cria, só neste computador:
//  - luzes nativas do Owlbear (revelam a névoa) para os tokens que ESTE jogador controla;
//  - paredes nativas nas bordas das formas de névoa (cortadas pelas portas abertas);
//  - o brilho colorido/animado e as portas por cima.
// ======================================================================
let role = "PLAYER";
let myId = "";
// Mestre: null = vê todas as luzes; ou o id de um jogador para ver como ele (prévia, só neste computador).
const readView = () => { try { return localStorage.getItem(VIEW_KEY) || null; } catch { return null; } };
let gmView = readView();
const viewer = () => (role === "GM" ? gmView : myId);
let dpi = 150;
let scale = DEFAULT_SCALE;
let settings = normSettings();
let walls = [], srcs = [], tokens = [], legacyDoors = [], ctrls = [];
let doorMap = {};           // portas (dados da cena)
let groups = {};            // grupos de interruptores/botões (dados da cena)
let linkSrc = null;         // mestre linkando: id do interruptor/botão escolhido
let doomDoor = null;        // mestre com Shift no "criar porta": porta sob o cursor (vermelha, clique apaga)
let partyIds = new Set();   // jogadores (não mestres) na sala — prévia "visão dos jogadores"
let selection = [];
let sceneOn = false;
const readSel = () => { try { return localStorage.getItem(SEL_DOOR) || null; } catch { return null; } };
let selDoor = readSel();    // porta selecionada pelo mestre (contorno do lado que abre)

const anim = new Map();     // porta -> { p, from, target, start }
const live = new Map();     // porta -> { p, t }: posição enquanto uma mão empurra (sem animação)
const have = new Map();     // id local -> { type, val }
let lastDoorGeo = [];       // para clique e mão nas portas
let lastBlock = [];         // paredes + folhas das portas (colisão)
const prevPos = new Map();  // token -> última posição conhecida (colisão)
let showEdges = false;      // mestre criando porta: destaca as bordas da névoa por cima dela
let explore = null;         // modo Exploração deste jogador: { id, eyes }
let hoverDoor = null;
let lastBlockSig = "";
// Modo Exploração: mira (quanto a lanterna/visão está girada em relação ao token, em graus) e posição ao vivo.
// A mira fica gravada no token (aimRel) de tempos em tempos e vai aos outros jogadores ao vivo enquanto o mouse mexe.
const liveAim = new Map();   // token -> { rel, t }
let livePose = null;         // { id, x, y }: personagem deste computador andando no modo Exploração
function facingOf(it, s) {
  const lv = liveAim.get(it.id);
  const rel = lv && performance.now() - lv.t < 3000 ? lv.rel : (s?.aimRel || 0);
  return (it.rotation || 0) + rel;
}
const posOf = (it) => (livePose && livePose.id === it.id && explore?.id === it.id ? { x: livePose.x, y: livePose.y } : it.position);

// Itens de luz de cada token que giram/andam com a mira: refeitos a cada desenho; o caminho rápido só mexe neles.
let aimFx = new Map(), fxNext = new Map();
function fxAdd(tok, f) { if (!fxNext.has(tok)) fxNext.set(tok, []); fxNext.get(tok).push(f); }
const fastWant = new Map();
let fastBusy = false;
// Põe as luzes do token no lugar (posição P, virado para "face" graus) sem refazer a cena: só posição e giro.
function fastPose(tokId, P, face) {
  const list = aimFx.get(tokId);
  if (!list) return;
  const turn = settings.coneTurn || 0;
  const rad = (face * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  for (const f of list) {
    if (!have.has(f.id)) continue;
    let fn;
    if (f.kind === "gl" || f.kind === "gf") {
      const o = f.kind === "gf" ? flashOrigin({ position: P, rotation: face }, f.fpos, f.ext) : P;
      const pos = { x: o.x - f.r * (c - s), y: o.y - f.r * (s + c) };
      fn = (d) => { d.position = pos; d.rotation = face; };
    } else if (f.kind === "see") {
      const o = f.flash ? flashOrigin({ position: P, rotation: face }, f.fpos, f.ext) : P;
      const rot = face + (f.turn ? turn : 0);
      fn = (d) => { d.position = { x: o.x, y: o.y }; d.rotation = rot; };
    } else if (f.kind === "mask") {
      fn = (d) => { d.position = { x: P.x, y: P.y }; d.rotation = face; };
    }
    if (fn) fastWant.set(f.id, fn);
  }
  pumpFast();
}
async function pumpFast() {
  if (fastBusy) return;
  fastBusy = true;
  try {
    while (fastWant.size) {
      const fns = new Map(fastWant);
      fastWant.clear();
      await OBR.scene.local.updateItems([...fns.keys()].filter((id) => have.has(id)), (ds) => { for (const d of ds) fns.get(d.id)?.(d); }, true);
    }
  } catch (e) { console.warn("[Névoa] luz ao vivo", e); }
  finally { fastBusy = false; }
}
// Este computador, no modo Exploração: posição e mira novas (vêm da camada a cada quadro).
let renderPose = null, fxSentSig = "";        // onde o personagem estava no último redesenho
function setPose(id, pos, rel) {
  livePose = { id, x: pos.x, y: pos.y };
  liveAim.set(id, { rel, t: performance.now() });
  // as luzes do personagem são postas no lugar pela própria camada do modo (no mesmo quadro do token)
  // andou bastante: redesenha, para o brilho pegar as paredes do lugar novo (senão a cor vazava pela parede)
  if (!renderPose || Math.hypot(pos.x - renderPose.x, pos.y - renderPose.y) > dpi * 1.5) { renderPose = { x: pos.x, y: pos.y }; request(); }
  aimPending = { id, rel: Math.round(rel * 10) / 10 };
  const now = Date.now();
  if (now - aimSent >= 50) flushAim();
  else if (!aimTimer) aimTimer = setTimeout(() => { aimTimer = null; flushAim(); }, 50 - (now - aimSent));
}
// mira de outro jogador (só gira; a posição vem quando ele grava)
function remoteAim(id, rel) {
  liveAim.set(id, { rel, t: performance.now() });
  const it = tokens.find((t) => t.id === id);
  if (settings.engine !== "classic" && !worldBad) { request(); return; }   // 3.0: o efeito único é redesenhado
  if (it) fastPose(id, it.position, (it.rotation || 0) + rel);
}
let aimSent = 0, aimPending = null, aimTimer = null;
function flushAim() {
  if (!aimPending) return;
  aimSent = Date.now();
  const d = aimPending;
  aimPending = null;
  OBR.broadcast.sendMessage(AIM_LIVE, d, { destination: "REMOTE" }).catch(() => {});
}

// Mão empurrando uma porta: mostra na hora aqui e manda aos outros (sem gravar a cada movimento).
let liveSent = 0;
const livePending = new Map();
function setLive(id, p, local = true) {
  live.set(id, { p, t: performance.now() });
  request();
  if (!local) return;
  livePending.set(id, p);
  const now = Date.now();
  if (now - liveSent >= 50) flushLive();
  else setTimeout(flushLive, 50 - (now - liveSent));
}
function flushLive() {
  if (!livePending.size) return;
  liveSent = Date.now();
  const doors = Object.fromEntries(livePending);
  livePending.clear();
  OBR.broadcast.sendMessage(DOOR_LIVE, { doors }, { destination: "REMOTE" }).catch(() => {});
}

const L = (k) => `${ID}/local/${k}`;

// ---------- agendamento: roda no máximo a cada GAP ms, e em loop enquanto uma porta anima ----------
const GAP = 33;
let busy = false, again = false, timer = null, lastRun = 0;
function request() {
  if (busy) { again = true; return; }
  if (timer) return;
  timer = setTimeout(run, Math.max(0, lastRun + GAP - Date.now()));
}
async function run() {
  timer = null;
  if (busy) { again = true; return; }
  busy = true;
  lastRun = Date.now();
  let animating = false;
  try { if (sceneOn) animating = await render(); }
  catch (e) { console.error("[Névoa]", e); }
  finally {
    busy = false;
    if (again || animating) { again = false; request(); }
  }
}

function classify(items) {
  walls = []; srcs = []; tokens = []; legacyDoors = []; ctrls = [];
  for (const i of items) {
    if (i.metadata[CTRL_KEY] !== undefined) ctrls.push(i);
    if (isFogWall(i)) walls.push(i);   // formas da névoa do Owlbear = paredes
    else if (i.metadata[DOOR_KEY] !== undefined && i.type === "CURVE") legacyDoors.push(i);   // porta antiga (desenho)
    else {
      if (i.metadata[SRC_KEY] !== undefined) srcs.push(i);
      if (i.layer === "CHARACTER" || i.layer === "MOUNT" || i.metadata[SRC_KEY] !== undefined) tokens.push(i);
    }
  }
}

// Interruptores/botões criados com imagem SVG (o Owlbear mostra preto): o mestre troca para PNG.
let fixingCtrl = false;
async function fixCtrlImages() {
  if (role !== "GM" || fixingCtrl) return;
  const bad = ctrls.filter((i) => normCtrl(i.metadata[CTRL_KEY]).made && /\.svg(\?|$)/.test(i.image?.url || ""));
  if (!bad.length) return;
  fixingCtrl = true;
  try {
    await OBR.scene.items.updateItems(bad.map((i) => i.id), (ds) => {
      for (const d of ds) if (d.image) fixCtrlImage(d, !!groups[normCtrl(d.metadata[CTRL_KEY]).group]?.on);
    });
  } catch (e) { console.error("[Névoa] imagens dos controles", e); }
  finally { fixingCtrl = false; }
}

// 3.0 (motor próprio): as formas da névoa do Owlbear viram só paredes (ficam escondidas, senão o Owlbear as
// pinta por cima de tudo para os jogadores) e o "preencher com névoa" vira o nosso "Escurecer o mapa".
// Voltando ao motor clássico, o mestre desfaz isso (só nas formas que a extensão escondeu).
const HID_KEY = `${ID}/fog-hid`;
let fogBusy = false;
async function syncFogEngine() {
  if (role !== "GM" || fogBusy || !sceneOn) return;
  const own = settings.engine !== "classic";
  const flip = own ? walls.filter((w) => w.visible) : walls.filter((w) => !w.visible && w.metadata[HID_KEY]);
  let filled = null;
  try { filled = !!(await OBR.scene.fog.getFilled()); } catch {}
  const fixFill = own ? filled === true : filled === false && !!settings.dark;
  if (!flip.length && !fixFill) return;
  fogBusy = true;
  try {
    if (fixFill) {
      if (own) {
        const md = await OBR.scene.getMetadata();
        await OBR.scene.setMetadata({ [SETTINGS_KEY]: { ...(md[SETTINGS_KEY] || {}), dark: true } });
      }
      await OBR.scene.fog.setFilled(!own);
    }
    if (flip.length) {
      await OBR.scene.items.updateItems(flip.map((i) => i.id), (ds) => {
        for (const d of ds) {
          if (own) { d.visible = false; d.metadata[HID_KEY] = true; }
          else { d.visible = true; delete d.metadata[HID_KEY]; }
        }
      });
    }
  } catch (e) { console.error("[Névoa] motor da névoa", e); }
  finally { fogBusy = false; }
}

// Portas antigas eram desenhos escondidos: o mestre as passa para os dados da cena e apaga os desenhos.
let migrating = false;
async function migrateDoors() {
  if (role !== "GM" || !legacyDoors.length || migrating) return;
  migrating = true;
  try {
    const old = legacyDoors.slice();
    await editDoors((ds) => {
      for (const it of old) {
        const ends = doorEnds(it);
        if (!ends) continue;
        const { open, ...rest } = normDoor(it.metadata[DOOR_KEY]);
        ds[newDoorId()] = { ...rest, a: ends.a, b: ends.b };
      }
    });
    await OBR.scene.items.deleteItems(old.map((i) => i.id));
  } catch (e) { console.error("[Névoa] migrar portas", e); }
  finally { migrating = false; }
}

// ======================================================================
// Geometria do quadro atual
// ======================================================================
function geometry() {
  const now = performance.now();
  let animating = false;
  const geo = [];
  const alive = new Set();
  for (const [id, raw] of Object.entries(doorMap)) {
    const cfg = normDoor(raw);
    const ends = doorEndsOf(cfg);
    if (!ends) continue;
    alive.add(id);
    const target = doorTarget(cfg, groups);
    let a = anim.get(id);
    const lv = live.get(id);
    if (lv && now - lv.t < 2000) {
      // mão empurrando: segue na hora, sem animação
      if (!a) { a = {}; anim.set(id, a); }
      a.p = a.from = a.target = lv.p; a.start = now;
      if (Math.abs(target - lv.p) < 1e-3) live.delete(id);   // já gravado
    } else {
      if (lv) live.delete(id);
      if (!a) { a = { p: target, from: target, target, start: now }; anim.set(id, a); }
      else if (a.target !== target) { a.from = a.p; a.target = target; a.start = now; }
      if (a.p !== a.target) {
        const dur = Math.max(0.05, cfg.dur) * 1000 * Math.abs(a.target - a.from);
        const f = Math.min(1, (now - a.start) / dur);
        a.p = f >= 1 ? a.target : a.from + (a.target - a.from) * ease(f);
        if (f < 1) animating = true;
      }
    }
    const panels = doorPanels(ends, cfg, a.p);
    geo.push({ id, cfg: { ...cfg, p: a.p }, saved: target, ends, p: a.p, panel: panels[0], panels, grp: doorGroup(cfg, groups) });
  }
  for (const id of anim.keys()) if (!alive.has(id)) anim.delete(id);

  const lines = geo.map((g) => ({ ax: g.ends.a.x, ay: g.ends.a.y, bx: g.ends.b.x, by: g.ends.b.y }));
  const raw = walls.flatMap(wallSegments);
  const cut = cutByDoors(raw, lines, Math.max(2, dpi * 0.06));
  const block = cut.concat(geo.flatMap((g) => g.panels.filter((pn) => !pn.gone).map((pn) => ({ ax: pn.hx, ay: pn.hy, bx: pn.ex, by: pn.ey }))));
  lastDoorGeo = geo;
  lastBlock = block;
  return { animating, geo, cut, block };
}

// Cor da névoa do Owlbear vista pelo jogador (para a máscara do cone se confundir com ela).
const FOG_COLOR = "#0e0f16";
// Máscara do cone, no referencial do token (o item gira com ele): retângulo enorme com um buraco
// em forma de cone (ponta no centro) + o círculo do próprio token. "evenodd": o buraco fica transparente.
function coneMaskCmds(dir, half, rt, dpi) {
  const BIG = dpi * 2000, FAR = dpi * 1500, cmds = [];
  cmds.push([0, -BIG, -BIG], [1, BIG, -BIG], [1, BIG, BIG], [1, -BIG, BIG], [5]);
  const a0 = dir + half, a1 = dir - half + Math.PI * 2;   // volta por trás do token, de uma borda do cone à outra
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    cmds.push([i ? 1 : 0, rt * Math.cos(a), rt * Math.sin(a)]);
  }
  const m = Math.max(4, Math.ceil((half * 2 * 180) / Math.PI / 6));
  for (let i = 0; i <= m; i++) {   // arco de longe, de uma borda à outra
    const a = dir - half + (half * 2 * i) / m;
    cmds.push([1, FAR * Math.cos(a), FAR * Math.sin(a)]);
  }
  cmds.push([5]);
  return cmds;
}

// Piscar (timer): diz se a luz está acesa agora e guarda quando é a próxima troca, para redesenhar na hora certa.
let blinkNext = Infinity, blinkTimer = null;
function blinkOn(cfg) {
  const b = blinkState(cfg, Date.now());
  blinkNext = Math.min(blinkNext, b.next);
  return b.on;
}

function collectLights() {
  const out = [];
  for (const it of srcs) {
    if (!it.visible) continue;   // item escondido pelo mestre = luz apagada
    const s = normSrc(it.metadata[SRC_KEY], scale);
    if (!srcLit(s, groups)) continue;   // interruptor desligado
    const seed = seedOf(it.id);
    const face = facingOf(it, s);   // para onde a lanterna/visão aponta (no modo Exploração, segue o mouse sem girar o token)
    const rot = (face * Math.PI) / 180;
    const P = posOf(it), ext = halfExtent(it, dpi) * 0.7;
    const fixed = !s.owners.length;   // luz do mapa (lâmpada, tocha na parede): quase nunca é arrastada
    if (s.light.on && s.light.radius > 0 && blinkOn(s.light)) {
      out.push({ key: `${it.id}:l`, item: it.id, x: P.x, y: P.y, r: toPx(s.light.radius, scale, dpi), cone: null, cfg: s.light, seed, rot, fixed });
    }
    if (s.flash.on && s.flash.radius > 0 && blinkOn(s.flash)) {
      const o = flashOrigin({ position: P, rotation: face }, s.flash.pos, ext);
      const half = (Math.max(5, Math.min(360, s.flash.angle)) * Math.PI) / 360;
      // mesma direção da luz nativa e da máscara do cone (que usam rotação + "Direção da lanterna"):
      // antes o brilho ignorava esse ajuste e apontava para um lado enquanto a visão apontava para outro
      const dir = o.dir + ((settings.coneTurn || 0) * Math.PI) / 180;
      out.push({ key: `${it.id}:f`, item: it.id, x: o.x, y: o.y, r: toPx(s.flash.radius, scale, dpi), cone: { dir, half }, cfg: s.flash, seed, rot, fixed, fpos: s.flash.pos, ext });
    }
  }
  return out;
}

// ======================================================================
// Itens locais
// ======================================================================
const R = (v) => Math.round(v * 10) / 10;
// Paredes que fazem sombra numa luz (o shader aceita até NSEG).
// Com muitas paredes no alcance, pegar só as mais próximas deixava paredes de longe de fora e o brilho
// atravessava. Então: lança raios a partir da luz e fica só com a PRIMEIRA parede que cada raio encontra
// (as de trás já estão na sombra dela), mais as mais próximas de todas.
const RAYS = 1024;
function nearSegs(block, x, y, r) {
  const near = [];
  for (const s of block) {
    const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / L2));
    const d = Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
    if (d < r) near.push({ s, d });
  }
  near.sort((a, b) => a.d - b.d);
  if (near.length <= NSEG) return near.map((o) => o.s);
  const step = (Math.PI * 2) / RAYS;
  const best = new Float64Array(RAYS).fill(Infinity), who = new Int32Array(RAYS).fill(-1);
  near.forEach(({ s }, k) => {
    const a1 = Math.atan2(s.ay - y, s.ax - x), a2 = Math.atan2(s.by - y, s.bx - x);
    let span = a2 - a1;
    span = Math.atan2(Math.sin(span), Math.cos(span));   // arco mais curto entre as pontas
    const from = span >= 0 ? a1 : a2, len = Math.abs(span);
    const ex = s.bx - s.ax, ey = s.by - s.ay;
    const qx = s.ax - x, qy = s.ay - y;
    for (let i = Math.ceil(from / step), end = Math.floor((from + len) / step); i <= end; i++) {
      const ph = i * step, cx = Math.cos(ph), cy = Math.sin(ph);
      const den = cx * ey - cy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const tt = (qx * ey - qy * ex) / den;   // distância ao longo do raio
      if (tt <= 0) continue;
      const j = ((i % RAYS) + RAYS) % RAYS;
      if (tt < best[j]) { best[j] = tt; who[j] = k; }
    }
  });
  const keep = new Set(near.slice(0, 16).map((_, k) => k));   // as mais próximas sempre (peças pequenas entre raios)
  for (const k of who) if (k >= 0) keep.add(k);
  return [...keep].sort((a, b) => a - b).slice(0, NSEG).map((k) => near[k].s);
}
// ---------------------------------------------------------------- contorno dos tokens (sombra com o formato do PNG)
// Lê a transparência da imagem do token uma vez (64×64), tira o polígono convexo das partes opacas e
// reduz a NTP pontos. Enquanto a imagem não carregou (ou se o servidor não deixar ler), usa um círculo.
const outlineCache = new Map();   // url -> null (carregando) | false (falhou) | [{u,v}] (0..1 na imagem)
function hull2(pts) {
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function reduceHull(h, n) {
  const area = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  h = h.slice();
  while (h.length > n) {
    let best = 0, bv = Infinity;
    for (let i = 0; i < h.length; i++) { const v = area(h[(i - 1 + h.length) % h.length], h[i], h[(i + 1) % h.length]); if (v < bv) { bv = v; best = i; } }
    h.splice(best, 1);
  }
  return h;
}
function loadOutline(url) {
  if (outlineCache.has(url)) return;
  outlineCache.set(url, null);
  const img = new window.Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const N = 64, cv = document.createElement("canvas");
      cv.width = N; cv.height = N;
      const cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(img, 0, 0, N, N);
      const a = cx.getImageData(0, 0, N, N).data, pts = [];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (a[(y * N + x) * 4 + 3] > 110) pts.push({ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 });
      outlineCache.set(url, pts.length >= 3 ? reduceHull(hull2(pts), NTP).map((p) => ({ u: p.x / N, v: p.y / N })) : false);
    } catch { outlineCache.set(url, false); }   // imagem sem permissão de leitura: fica o círculo
    request();
  };
  img.onerror = () => { outlineCache.set(url, false); };
  img.src = url;
}
// Contorno do token no mapa (posição P): { r: raio que cobre tudo, pts: polígono ou null (círculo) }.
function tokOutline(t, P) {
  const img = t.image, g = t.grid;
  const fallback = { r: halfExtent(t, dpi) * 0.75, pts: null };
  if (!img?.url || !g || !(img.width > 0) || !(img.height > 0)) return fallback;
  loadOutline(img.url);
  const o = outlineCache.get(img.url);
  if (!o) return fallback;
  const k = dpi / (g.dpi || dpi), sx = (t.scale?.x ?? 1) * k, sy = (t.scale?.y ?? 1) * k;
  const rad = ((t.rotation || 0) * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  let r = 0;
  const pts = o.map(({ u, v }) => {
    const lx = (u * img.width - (g.offset?.x ?? img.width / 2)) * sx, ly = (v * img.height - (g.offset?.y ?? img.height / 2)) * sy;
    const q = { x: P.x + lx * c - ly * s, y: P.y + lx * s + ly * c };
    r = Math.max(r, Math.hypot(q.x - P.x, q.y - P.y));
    return q;
  });
  return { r: r || fallback.r, pts };
}
// Motor clássico (até a 2.9): luzes e paredes NATIVAS do Owlbear revelam a névoa dele; o brilho colorido por cima.
function classicFx(lights, geo, cut, block, wanted) {
  // --- luzes (brilho com sombra calculada no shader) ---
  for (const l of lights) {
    if (!(l.cfg.intensity > 0)) continue;
    const id = L(`glow/${l.key}`);
    // O brilho respeita paredes e portas (a cor só escapa pelo vão de uma porta aberta e "invade" o corredor).
    // O shader calcula as sombras no mapa a partir do centro (org) e do giro (rot) da luz.
    // Luz de token: busca paredes num raio maior, para cobrir o arrasto até o próximo redesenho.
    const segs = nearSegs(block, l.x, l.y, l.fixed ? l.r : l.r * 1.6);
    // tokens no caminho da luz fazem sombra no brilho (menos o próprio token que carrega a luz)
    const occ = tokens.filter((t) => t.visible && t.id !== l.item && (t.layer === "CHARACTER" || t.layer === "MOUNT"))
      .map((t) => { const tp = posOf(t), o = tokOutline(t, tp); return { x: tp.x, y: tp.y, r: o.r, pts: o.pts, d: Math.hypot(tp.x - l.x, tp.y - l.y) }; })
      .filter((t) => t.d < l.r + t.r && t.d > t.r).sort((a, b) => a.d - b.d).slice(0, NTOK);
    // O brilho gira com o token. O item gira em torno do canto, então o canto é posto de modo que
    // o centro do brilho caia na luz; o cone vai no referencial do token.
    const rot = l.rot;
    const uni = [
      { name: "size", value: { x: l.r * 2, y: l.r * 2 } },
      { name: "color", value: hexToVec3(l.cfg.color) },
      { name: "intensity", value: l.cfg.intensity },
      { name: "coneHalf", value: l.cone ? l.cone.half : 0 },
      { name: "dir", value: l.cone ? l.cone.dir - rot : 0 },
      { name: "anim", value: ANIM_CODE[l.cfg.anim] ?? 0 },
      { name: "speed", value: l.cfg.speed || 1 },
      { name: "seed", value: l.seed },
      { name: "org", value: { x: l.x, y: l.y } },
      { name: "rot", value: rot },
      ...segUniforms(segs),
      ...tokUniforms(occ),
    ];
    const occV = occ.map((t) => [R(t.x), R(t.y), R(t.r), ...(t.pts || []).map((q) => [R(q.x), R(q.y)])]);
    const c = Math.cos(rot), s = Math.sin(rot);
    const pos = { x: l.x - l.r * (c - s), y: l.y - l.r * (s + c) };
    const deg = (rot * 180) / Math.PI;
    // personagem no modo Exploração: a extensão põe o brilho no lugar a cada quadro (solto do token)
    const att = explore?.id !== l.item;
    fxAdd(l.item, { id, kind: l.cone ? "gf" : "gl", r: l.r, fpos: l.fpos, ext: l.ext, uni: att ? null : uni });
    wanted.set(id, {
      type: att ? "light" : "light-x",
      sval: JSON.stringify([R(l.r), l.cfg, l.cone, segs.map((q) => [R(q.ax), R(q.ay), R(q.bx), R(q.by)]), occV]),
      val: JSON.stringify([R(pos.x), R(pos.y), R(deg), R(l.r), l.cfg, l.cone, segs.map((q) => [R(q.ax), R(q.ay), R(q.bx), R(q.by)]), occV]),
      // preso ao token: anda e gira junto com a ferramenta Mover padrão do Owlbear, em tempo real
      build: () => buildEffect().id(id).effectType("STANDALONE").width(l.r * 2).height(l.r * 2).position(pos).rotation(deg)
        // SCREEN: as cores se somam (azul perto de vermelho fica rosa) em vez de uma cobrir a outra
        .sksl(SKSL_LIGHT).uniforms(uni).blendMode("SCREEN").layer("ATTACHMENT").attachedTo(att ? l.item : undefined)
        .disableAttachmentBehavior(["SCALE", "COPY"]).locked(true).disableHit(true).build(),
      patch: (d) => { d.position = pos; d.rotation = deg; d.width = l.r * 2; d.height = l.r * 2; d.uniforms = uni; },
    });
  }

  // --- visão: luzes nativas do Owlbear, que revelam a névoa (cada jogador só as dos seus tokens) ---
  const who = viewer();
  const falloff = settings.softEdge ? 1.5 : 0.2;
  const srcR = dpi * 0.17;
  // PRIMÁRIA: a visão do próprio jogador (seus tokens) — revela a névoa.
  // SECUNDÁRIA: luz que não é dele (lâmpada do mapa...) — só aparece onde a visão do jogador alcança
  // (linha de visão de uma luz primária). Assim uma sala acesa não se revela atrás de parede/porta fechada.
  const see = (key, it, o) => {
    const id = L(`see/${it.id}:${key}`);
    // AUXILIARY: revela a névoa, mas não conta como linha de visão para as luzes secundárias (lâmpadas do mapa)
    const type = o.secondary ? "SECONDARY" : o.aux ? "AUXILIARY" : "PRIMARY";
    const sval = JSON.stringify([R(o.r), o.inner, o.outer, o.falloff ?? falloff, o.src ?? srcR, type]);
    const val = JSON.stringify([R(o.x), R(o.y), R(o.rot)]) + sval;
    const apply = (d) => {
      d.position = { x: o.x, y: o.y }; d.rotation = o.rot;
      d.attenuationRadius = o.r; d.sourceRadius = o.src ?? srcR; d.falloff = o.falloff ?? falloff;
      d.innerAngle = o.inner; d.outerAngle = o.outer; d.lightType = type;
    };
    const att = explore?.id !== it.id;
    if (o.fx) fxAdd(it.id, { id, kind: "see", ...o.fx });
    wanted.set(id, {
      type: att ? "see" : "see-x", val, sval,
      // preso ao token: o Owlbear move e gira a luz junto, em tempo real, com a ferramenta Mover padrão
      build: () => { const b = buildLight().id(id); if (att) b.attachedTo(it.id).disableAttachmentBehavior(["SCALE", "COPY"]);
        const d = b.locked(true).disableHit(true).build(); apply(d); return d; },
      patch: apply,
    });
  };
  const coneToks = [], mineToks = [];
  const tokWall = (id, pts) => {
    const val = JSON.stringify(pts.map((p) => [R(p.x), R(p.y)]));
    wanted.set(id, {
      type: "wallv", val,
      build: () => buildWall().id(id).points(pts).position({ x: 0, y: 0 }).locked(true).disableHit(true).build(),
      patch: (d) => { d.points = pts; },
    });
  };
  for (const it of srcs) {
    if (!it.visible) continue;
    const s = normSrc(it.metadata[SRC_KEY], scale);
    if (!revealsFor(s, who)) continue;
    const c = posOf(it), rot = facingOf(it, s);
    // modo Exploração com os olhos fechados: o personagem não enxerga nada (só ele mesmo)
    const closed = !!explore?.eyes && explore.id === it.id;
    const lit = srcLit(s, groups) && !closed;
    // dono: marcado na aba Jogadores, ou token do jogador no Owlbear (criou / último a mover)
    // prévia "visão dos jogadores": conta como deles o token marcado para algum jogador, ou que um jogador criou/moveu
    const mine = who === null ? (s.owners.length > 0 || it.layer === "CHARACTER")
      : who === PARTY ? s.owners.length > 0 || [...partyIds].some((pid) => isMine(it, pid))
      : ownedBy(s, who) || isMine(it, who);
    const secondary = who !== null && !mine;   // mestre (vendo tudo): tudo primário
    // visão em cone: o jogador só enxerga à frente do personagem (a própria luz dele também vira cone).
    // O mestre vendo tudo não é limitado; na prévia "visão dos jogadores" o cone aparece.
    const cone = who !== null && mine && s.vision.cone;
    const ca = s.vision.angle, crot = rot + (settings.coneTurn || 0);
    const round = (o) => (cone ? { ...o, rot: crot, inner: Math.max(5, ca - 10), outer: ca, fx: { turn: true } } : { ...o, inner: 360, outer: 360, fx: {} });
    if (lit && s.light.on && s.light.radius > 0 && blinkOn(s.light)) see("l", it, round({ x: c.x, y: c.y, rot, r: toPx(s.light.radius, scale, dpi), secondary }));
    if (lit && s.flash.on && s.flash.radius > 0 && blinkOn(s.flash)) {
      const ext = halfExtent(it, dpi) * 0.7;
      const o = flashOrigin({ position: c, rotation: rot }, s.flash.pos, ext);
      const a = Math.max(5, Math.min(360, s.flash.angle));
      see("f", it, { x: o.x, y: o.y, rot: rot + (settings.coneTurn || 0), r: toPx(s.flash.radius, scale, dpi), inner: a * 0.75, outer: a, secondary,
        fx: { turn: true, flash: true, fpos: s.flash.pos, ext } });
    }
    if (mine && s.vision.radius > 0 && !closed)   // enxerga no escuro (não com os olhos fechados)
      see("v", it, round({ x: c.x, y: c.y, rot, r: toPx(s.vision.radius, scale, dpi), falloff: 1.5 }));
    if (mine)                          // o próprio token sempre aparece para quem o controla
      // com cone: auxiliar, senão as lâmpadas do mapa apareceriam atrás e dos lados (linha de visão em volta toda)
      see("s", it, { x: c.x, y: c.y, rot, r: halfExtent(it, dpi) + dpi * 0.25, inner: 360, outer: 360, falloff: 2, src: 0, aux: cone, fx: {} });
    if (cone) coneToks.push({ it, ca, rt: halfExtent(it, dpi) + dpi * 0.25 });
    if (mine) mineToks.push(it);
  }

  // --- outros tokens tapam a visão do jogador ---
  // Para cada token que não é dele, uma parede curta (só neste computador) atravessando o token, de frente para
  // o personagem que olha. A luz do jogador (e as lâmpadas que ele vê) não passa: fica uma sombra atrás do token.
  // Tokens que carregam luz acesa não ganham parede (senão a luz deles ficaria presa).
  if (who !== null && who !== PARTY && mineToks.length) {
    const mineIds = new Set(mineToks.map((t) => t.id));
    for (const t of tokens) {
      if (!t.visible || mineIds.has(t.id) || !(t.layer === "CHARACTER" || t.layer === "MOUNT")) continue;
      const ts = t.metadata[SRC_KEY] !== undefined ? normSrc(t.metadata[SRC_KEY], scale) : null;
      if (ts && (ownedBy(ts, who) || ((ts.light.on || ts.flash.on) && srcLit(ts, groups)))) continue;
      if (isMine(t, who)) continue;
      let v = null, vd = Infinity;   // personagem do jogador mais perto deste token
      for (const m of mineToks) { const mp = posOf(m), d = Math.hypot(mp.x - t.position.x, mp.y - t.position.y); if (d < vd) { vd = d; v = mp; } }
      const h = halfExtent(t, dpi) * 0.7;
      if (!v || vd < h * 1.5 || vd > dpi * 40) continue;
      const ux = (t.position.x - v.x) / vd, uy = (t.position.y - v.y) / vd;
      const p1 = { x: t.position.x - uy * h, y: t.position.y + ux * h }, p2 = { x: t.position.x + uy * h, y: t.position.y - ux * h };
      tokWall(L(`wallv/tok/${t.id}`), [p1, p2]);
    }
  }

  // --- visão em cone: máscara escura (cor da névoa) sobre tudo o que está fora do cone ---
  // O Owlbear calcula a linha de visão das lâmpadas (luz secundária) em volta toda, ignorando o ângulo do cone;
  // então a lâmpada aparecia atrás do personagem. A máscara fica presa ao token (anda e gira junto, na hora)
  // e cobre tudo fora do cone, menos o próprio token. Só com um token em cone (dois cones se sobrepondo
  // abririam buraco errado).
  if (coneToks.length === 1) {
    const { it, ca, rt } = coneToks[0];
    const id = L("cone-mask");
    const turn = ((settings.coneTurn || 0) * Math.PI) / 180;
    const cmds = coneMaskCmds(-Math.PI / 2 + turn, (ca * Math.PI) / 360, rt, dpi);
    const shape = JSON.stringify([R(ca), R(rt), settings.coneTurn || 0]);
    const rot = facingOf(it, normSrc(it.metadata[SRC_KEY], scale));
    const P = posOf(it), att = explore?.id !== it.id;
    fxAdd(it.id, { id, kind: "mask" });
    wanted.set(id, {
      type: att ? "cone-mask" : "cone-mask-x", sval: shape, val: JSON.stringify([R(P.x), R(P.y), R(rot)]) + shape,
      build: () => { const b = buildPath().id(id).commands(cmds).fillRule("evenodd").fillColor(FOG_COLOR).fillOpacity(1).strokeOpacity(0)
        .strokeWidth(0).position(P).rotation(rot).layer("POINTER").zIndex(0);
        if (att) b.attachedTo(it.id).disableAttachmentBehavior(["SCALE", "COPY"]);
        return b.locked(true).disableHit(true).build(); },
      patch: (d) => { d.position = P; d.rotation = rot; d.commands = cmds; },
    });
  }

  // --- paredes nativas: bordas da névoa (com o vão das portas) + folha de cada porta ---
  const wallItem = (id, pts) => {
    const val = JSON.stringify(pts.map((p) => [R(p.x), R(p.y)]));
    wanted.set(id, {
      type: "wallv", val,
      build: () => buildWall().id(id).points(pts).position({ x: 0, y: 0 }).locked(true).disableHit(true).build(),
      patch: (d) => { d.points = pts; },
    });
  };
  chainSegments(cut).forEach((line, i) => { if (line.length > 1) wallItem(L(`wallv/${i}`), line); });
  for (const g of geo) g.panels.forEach((pn, i) => {
    if (!pn.gone) wallItem(L(`wallv/door/${g.id}${i ? `:${i}` : ""}`), [{ x: pn.hx, y: pn.hy }, { x: pn.ex, y: pn.ey }]);
  });
}

// ======================================================================
// 3.0 — névoa e luz próprias: UM efeito (shader) por computador, sem luzes/paredes nativas do Owlbear.
// O efeito fica preso ao personagem principal (âncora) e o Owlbear passa a posição e o giro dele ao vivo,
// então visão e lanterna dele andam junto, em tempo real, até arrastando com a ferramenta Mover.
// ======================================================================
const WORLD_CELLS = 400;    // lado do efeito, em células (cobre o mapa inteiro em volta da âncora)
// Trava de segurança: se o navegador fechar logo depois de criar o efeito (placa de vídeo não aguentou),
// na próxima vez ESTE computador não cria mais o efeito nesta versão (volta ao motor clássico só aqui).
const VER = new URL(import.meta.url).searchParams.get("v") || "?";
const CRASH_KEY = `${ID}/world-crash`;
const worldBad = (() => { try { return localStorage.getItem(CRASH_KEY) === VER; } catch { return false; } })();
let crashTimer = null, crashWarned = false;
function armCrashGuard() {
  try { localStorage.setItem(CRASH_KEY, VER); } catch {}
  clearTimeout(crashTimer);
  crashTimer = setTimeout(() => { try { localStorage.removeItem(CRASH_KEY); } catch {} }, 15000);
}
const brighten = (c) => { const m = Math.max(c.x, c.y, c.z, 0.05); return [c.x / m, c.y / m, c.z / m]; };
// junta as listas de paredes (cada uma já ordenada por importância), uma de cada vez, até o limite do shader
function mergeSegs(pools, max) {
  const out = [], seen = new Set();
  for (let i = 0; out.length < max; i++) {
    let any = false;
    for (const p of pools) {
      if (i >= p.length) continue;
      any = true;
      if (!seen.has(p[i])) { seen.add(p[i]); out.push(p[i]); if (out.length >= max) break; }
    }
    if (!any) break;
  }
  return out;
}
function worldFx(lights, block, wanted) {
  const who = viewer();
  const mode = who === null ? 0 : 1;   // 0 = mestre vendo tudo (sem névoa) · 1 = só o que os personagens enxergam
  const dark = !!settings.dark;
  const turnDeg = settings.coneTurn || 0, turn = (turnDeg * Math.PI) / 180;
  // personagens pelos quais este computador enxerga
  const views = [];
  if (mode) {
    for (const it of tokens) {
      if (!it.visible && role !== "GM") continue;
      const has = it.metadata[SRC_KEY] !== undefined;
      const s = normSrc(it.metadata[SRC_KEY], scale);
      const mine = who === PARTY ? (has && s.owners.length > 0) || [...partyIds].some((pid) => isMine(it, pid))
        : (has && ownedBy(s, who)) || isMine(it, who);
      if (!mine) continue;
      const face = facingOf(it, s);
      views.push({
        it, s, P: posOf(it), face,
        half: s.vision.cone ? (s.vision.angle * Math.PI) / 360 : 0,
        rv: toPx(s.vision.radius, scale, dpi),
        rt: halfExtent(it, dpi) + dpi * 0.25,
      });
    }
  }
  // âncora: personagem do modo Exploração > selecionado > primeiro; mestre vendo tudo: token com luz selecionado
  let A = views.find((v) => explore?.id === v.it.id) || views.find((v) => selection.includes(v.it.id)) || views[0] || null;
  if (!A && mode === 0) {
    const pickId = explore?.id || selection.find((id) => lights.some((l) => l.item === id));
    const it = pickId && tokens.find((t) => t.id === pickId);
    if (it) { const s = normSrc(it.metadata[SRC_KEY], scale); A = { it, s, P: posOf(it), face: facingOf(it, s), half: 0, rv: 0, rt: 0 }; }
  }
  const usable = lights.filter((l) => l.r > 0);
  // nada a fazer: sem escuro, sem luzes e nada escondido
  if (mode === 0 && !dark && !usable.length) return;
  if (mode === 1 && !dark && !views.length && !block.length) return;

  const C = A ? A.P : (() => {   // centro do efeito sem âncora: meio das paredes/luzes
    const ps = block.flatMap((q) => [{ x: q.ax, y: q.ay }, { x: q.bx, y: q.by }]).concat(usable.map((l) => ({ x: l.x, y: l.y })));
    if (!ps.length) return { x: 0, y: 0 };
    return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  })();
  const face = A ? A.face : 0, rd = (face * Math.PI) / 180, fwdAbs = rd - Math.PI / 2 + turn;
  const cs = Math.cos(rd), sn = Math.sin(rd);
  const extra = views.filter((v) => v !== A)
    .sort((a, b) => Math.hypot(a.P.x - C.x, a.P.y - C.y) - Math.hypot(b.P.x - C.x, b.P.y - C.y)).slice(0, NVX);

  // luzes: as que andam com a âncora vão no referencial dela (o shader as põe no lugar a cada quadro)
  const ls = usable.map((l) => {
    const follow = !!A && l.item === A.it.id;
    const color = brighten(hexToVec3(l.cfg.color));
    const intensity = Math.min(2, 0.5 + (Number(l.cfg.intensity) || 0));
    const base = { r: l.r, color, half: l.cone ? l.cone.half : 0, intensity, anim: ANIM_CODE[l.cfg.anim] ?? 0, seed: l.seed, speed: l.cfg.speed || 1, follow };
    if (!follow) return { ...base, x: l.x, y: l.y, dir: l.cone ? l.cone.dir : 0, d: Math.hypot(l.x - C.x, l.y - C.y) - l.r };
    const dx = l.x - C.x, dy = l.y - C.y;
    return { ...base, x: dx * cs + dy * sn, y: -dx * sn + dy * cs, dir: l.cone ? l.cone.dir - fwdAbs : 0, d: -1e9, wx: l.x, wy: l.y };
  }).sort((a, b) => a.d - b.d).slice(0, NL);

  // paredes: primeiro as que a âncora vê (primeira parede de cada raio), depois as das luzes e dos outros personagens
  const pools = [];
  if (A && mode) pools.push(nearSegs(block, A.P.x, A.P.y, Infinity));
  for (const v of extra) pools.push(nearSegs(block, v.P.x, v.P.y, Infinity));
  for (const l of ls) {
    const x = l.follow ? l.wx : l.x, y = l.follow ? l.wy : l.y;
    pools.push(nearSegs(block, x, y, l.follow ? l.r * 1.6 : l.r));
  }
  if (pools.length > 1 && A && mode) pools.splice(1, 0, pools[0]);   // a visão da âncora conta em dobro
  const segs = mergeSegs(pools, NSW);

  // tokens que tapam a visão e fazem sombra nas luzes (com o contorno do PNG)
  const viewIds = new Set(views.map((v) => v.it.id));
  if (A) viewIds.add(A.it.id);
  const occ = tokens.filter((t) => t.visible && !viewIds.has(t.id) && (t.layer === "CHARACTER" || t.layer === "MOUNT"))
    .map((t) => {
      const tp = posOf(t), o = tokOutline(t, tp);
      const pts = o.pts?.length >= 3 ? o.pts : Array.from({ length: 8 }, (_, j) => ({ x: tp.x + o.r * Math.cos((j / 8) * Math.PI * 2), y: tp.y + o.r * Math.sin((j / 8) * Math.PI * 2) }));
      return { pts, d: Math.hypot(tp.x - C.x, tp.y - C.y) };
    })
    .filter((t) => t.d < dpi * 40).sort((a, b) => a.d - b.d).slice(0, NOCC);

  const closed = !!A && !!explore?.eyes && explore.id === A.it.id;
  const uni = worldUniforms({
    mode, dark, amb: mode === 0 ? 0.45 : 0, fog: [0.055, 0.059, 0.086],
    pv: !!A && mode === 1, turn, p0: A ? { half: A.half, rv: A.rv, rt: A.rt } : null, closed,
    vx: extra.map((v) => ({ x: v.P.x, y: v.P.y, half: v.half, fwd: (v.face * Math.PI) / 180 - Math.PI / 2 + turn, rv: v.rv, rt: v.rt })),
    segs, occ, lights: ls,
  });
  const H = dpi * WORLD_CELLS, r = H / 2;
  const pos = { x: C.x - r * (cs - sn), y: C.y - r * (sn + cs) };
  const id = L("world");
  const att = A && explore?.id !== A.it.id ? A.it.id : null;
  // modo Exploração: a camada do modo põe o efeito no lugar a cada quadro (solto do token)
  if (A && !att && explore?.id === A.it.id) fxAdd(A.it.id, { id, kind: "gl", r, uni: null });
  const sval = JSON.stringify(uni.map((u) => u.value).map((v) => (typeof v === "number" ? R(v) : [R(v.x), R(v.y), R(v.z ?? 0)])));
  wanted.set(id, {
    // trocar de âncora = item novo (o "preso a" não muda depois de criado)
    type: att ? `world:${att}` : explore && A && explore.id === A.it.id ? "world-x" : "world",
    sval, val: JSON.stringify([R(pos.x), R(pos.y), R(face)]) + sval,
    build: () => {
      armCrashGuard();
      const b = buildEffect().id(id).effectType("STANDALONE").width(H).height(H).position(pos).rotation(face)
        .sksl(SKSL_WORLD).uniforms(uni).layer("POST_PROCESS");
      if (att) b.attachedTo(att).disableAttachmentBehavior(["SCALE", "COPY", "VISIBLE"]);
      return b.locked(true).disableHit(true).build();
    },
    patch: (d) => { d.position = pos; d.rotation = face; d.uniforms = uni; },
  });
}

async function render() {
  blinkNext = Infinity;
  fxNext = new Map();
  const { animating, geo, cut, block } = geometry();
  const lights = collectLights();
  const wanted = new Map();   // id -> { type, val, build(), patch(d) }

  if (worldBad && settings.engine !== "classic" && !crashWarned) {
    crashWarned = true;
    OBR.notification.show("Névoa & Portas: o efeito de névoa 3.0 travou este navegador da última vez. Neste computador ficou desligado (motor clássico).", "WARNING").catch(() => {});
  }
  if (settings.engine === "classic" || worldBad) classicFx(lights, geo, cut, block, wanted);
  else worldFx(lights, block, wanted);

  // --- portas (folha que gira / desliza / some) ---
  const th = Math.max(4, dpi * 0.12);
  // cor escolhida (ou a do estilo) + contorno mais escuro
  const darker = (hex) => {
    const v = parseInt(String(hex).replace("#", ""), 16) || 0;
    const f = (s) => Math.round(((v >> s) & 255) * 0.35).toString(16).padStart(2, "0");
    return `#${f(16)}${f(8)}${f(0)}`;
  };
  const panelShape = (id, g, p, ghost, k = 0) => {
    const pn = p === g.p ? g.panels[k] : doorPanels(g.ends, g.cfg, p)[k];
    const op = ghost ? 1 : (pn.alpha ?? 1);   // porta que some: vai ficando transparente
    if (op < 0.03) return;
    const n = { x: -Math.sin(pn.th), y: Math.cos(pn.th) };
    const pos = { x: pn.hx - n.x * th / 2, y: pn.hy - n.y * th / 2 };
    const rot = (pn.th * 180) / Math.PI;
    const fillC = /^#[0-9a-f]{6}$/i.test(g.cfg.color || "") ? g.cfg.color : (DOOR_COLORS[g.cfg.style] || DOOR_COLORS.swing);
    const look = [fillC, darker(fillC)];
    wanted.set(id, {
      type: ghost ? "ghost" : "door", val: JSON.stringify([pos, rot, pn.L, th, R(op), look]), sval: JSON.stringify([pn.L, th, R(op), look]),
      build: () => buildShape().id(id).shapeType("RECTANGLE").width(pn.L).height(th).position(pos).rotation(rot)
        .fillColor(ghost ? "#ffb347" : look[0]).fillOpacity(ghost ? 0.3 : op)
        .strokeColor(ghost ? "#ffb347" : look[1]).strokeOpacity(ghost ? 0.8 : op).strokeWidth(Math.max(1, dpi * 0.015))
        .strokeDash(ghost ? [6, 6] : [])
        .layer(ghost ? "POINTER" : "PROP").locked(true).disableHit(true).build(),
      patch: (d) => {
        d.position = pos; d.rotation = rot; d.width = pn.L; d.height = th;
        if (!ghost) { d.style.fillOpacity = op; d.style.strokeOpacity = op; d.style.fillColor = look[0]; d.style.strokeColor = look[1]; }
      },
    });
  };
  for (const g of geo) {
    g.panels.forEach((_, k) => panelShape(L(`door/${g.id}${k ? `:${k}` : ""}`), g, g.p, false, k));
    if (role === "GM") {
      if (g.id === selDoor || g.id === doomDoor) {   // selecionada (ou prestes a ser apagada): contorno da porta
        const color = g.id === doomDoor ? "#ff4d4f" : "#ffb347";
        const id = L(`selbox/${g.id}`);
        const cmds = [[0, g.ends.a.x, g.ends.a.y], [1, g.ends.b.x, g.ends.b.y]];
        wanted.set(id, {
          type: "selbox", val: JSON.stringify([cmds, color]),
          build: () => buildPath().id(id).commands(cmds).fillOpacity(0).strokeColor(color).strokeOpacity(0.95)
            .strokeWidth(Math.max(4, dpi * 0.16)).layer("POINTER").locked(true).disableHit(true).build(),
          patch: (d) => { d.commands = cmds; d.style.strokeColor = color; },
        });
      }
      if (g.id === selDoor && g.cfg.style !== "vanish") {   // porta selecionada: mostra para onde abre
        g.panels.forEach((_, k) => panelShape(L(`ghost/${g.id}${k ? `:${k}` : ""}`), g, 1, true, k));
        if (g.cfg.side === "both" && isSwingLike(g.cfg)) g.panels.forEach((_, k) => panelShape(L(`ghost2/${g.id}${k ? `:${k}` : ""}`), g, -1, true, k));
      }
      if (g.cfg.locked) {
        const id = L(`lock/${g.id}`);
        const c = { x: (g.ends.a.x + g.ends.b.x) / 2, y: (g.ends.a.y + g.ends.b.y) / 2 };
        const sz = dpi * 0.22;
        wanted.set(id, {
          type: "lock", val: JSON.stringify([c, sz]),
          build: () => buildShape().id(id).shapeType("CIRCLE").width(sz).height(sz).position(c)
            .fillColor("#e03131").fillOpacity(0.95).strokeColor("#ffffff").strokeWidth(Math.max(1, dpi * 0.02))
            .layer("POINTER").locked(true).disableHit(true).build(),
          patch: (d) => { d.position = c; d.width = sz; d.height = sz; },
        });
      }
    }
  }

  // --- modo Exploração: porta sob o mouse, ao alcance, fica com um brilho (pode puxar/empurrar) ---
  const hg = hoverDoor && geo.find((g) => g.id === hoverDoor);
  if (hg) {
    const id = L("hover");
    const cmds = [[0, hg.ends.a.x, hg.ends.a.y], [1, hg.ends.b.x, hg.ends.b.y]];
    hg.panels.forEach((pn) => { if (!pn.gone) cmds.push([0, pn.hx, pn.hy], [1, pn.ex, pn.ey]); });
    wanted.set(id, {
      type: "hover", val: JSON.stringify(cmds.map((c) => c.map((v) => R(v)))),
      build: () => buildPath().id(id).commands(cmds).fillOpacity(0).strokeColor("#fff3c4").strokeOpacity(0.45)
        .strokeWidth(Math.max(4, dpi * 0.2)).layer("POINTER").locked(true).disableHit(true).build(),
      patch: (d) => { d.commands = cmds; },
    });
  }

  // --- criando portas (mestre): bordas da névoa destacadas POR CIMA da névoa, para ver onde a porta pode ir ---
  if (role === "GM" && showEdges && cut.length) {
    const cmds = [];
    for (const line of chainSegments(cut)) {
      cmds.push([0, line[0].x, line[0].y]);
      for (let i = 1; i < line.length; i++) cmds.push([1, line[i].x, line[i].y]);
    }
    const id = L("edges");
    wanted.set(id, {
      type: "edges", val: JSON.stringify([cmds, dpi]),
      build: () => buildPath().id(id).commands(cmds).fillOpacity(0).strokeColor("#ffb347").strokeOpacity(0.9)
        .strokeWidth(Math.max(2, dpi * 0.04)).strokeDash([dpi * 0.12, dpi * 0.06]).layer("POINTER").locked(true).disableHit(true).build(),
      patch: (d) => { d.commands = cmds; },
    });
  }

  // --- mestre: linhas do interruptor/botão (linkando ou selecionado) até as lâmpadas/portas do grupo ---
  if (role === "GM") {
    const show = new Set([linkSrc, ...selection].filter(Boolean));
    for (const c of ctrls) {
      if (!show.has(c.id)) continue;
      const k = normCtrl(c.metadata[CTRL_KEY]);
      if (!k.group) continue;
      const cmds = [];
      const to = (p) => { cmds.push([0, c.position.x, c.position.y], [1, p.x, p.y]); };
      if (k.kind === "switch") for (const s of srcs) { if (normSrc(s.metadata[SRC_KEY], scale).group === k.group) to(s.position); }
      else for (const g of geo) if (g.cfg.group === k.group) to({ x: (g.ends.a.x + g.ends.b.x) / 2, y: (g.ends.a.y + g.ends.b.y) / 2 });
      const color = k.kind === "switch" ? "#ffd43b" : "#69db7c";
      const id = L(`link/${c.id}`);
      const ring = L(`linkring/${c.id}`);
      const sz = dpi * (c.id === linkSrc ? 0.8 : 0.6);
      wanted.set(ring, {
        type: "linkring", val: JSON.stringify([c.position, sz, color]),
        build: () => buildShape().id(ring).shapeType("CIRCLE").width(sz).height(sz).position(c.position).fillOpacity(0)
          .strokeColor(color).strokeWidth(Math.max(2, dpi * 0.04)).strokeDash(c.id === linkSrc ? [dpi * 0.1, dpi * 0.06] : [])
          .layer("POINTER").locked(true).disableHit(true).build(),
        patch: (d) => { d.position = c.position; d.width = sz; d.height = sz; },
        sval: JSON.stringify([sz, color]),
      });
      if (!cmds.length) continue;
      wanted.set(id, {
        type: "link", val: JSON.stringify(cmds),
        build: () => buildPath().id(id).commands(cmds).fillOpacity(0).strokeColor(color).strokeOpacity(0.9)
          .strokeWidth(Math.max(2, dpi * 0.03)).strokeDash([dpi * 0.08, dpi * 0.08]).layer("POINTER").locked(true).disableHit(true).build(),
        patch: (d) => { d.commands = cmds; },
      });
    }
  }

  // --- relevo nas bordas da névoa (opcional) ---
  if (settings.showWalls && cut.length) {
    const cmds = [];
    for (const line of chainSegments(cut)) {
      cmds.push([0, line[0].x, line[0].y]);
      for (let i = 1; i < line.length; i++) cmds.push([1, line[i].x, line[i].y]);
    }
    const val = JSON.stringify([cmds, dpi]);
    const mk = (id, color, w, z) => wanted.set(id, {
      type: "wall", val,
      build: () => buildPath().id(id).commands(cmds).fillOpacity(0).strokeColor(color).strokeOpacity(1)
        .strokeWidth(w).layer("PROP").zIndex(z).locked(true).disableHit(true).build(),
      patch: (d) => { d.commands = cmds; d.style.strokeWidth = w; },
    });
    mk(L("wall-outer"), "#1c1c22", dpi * 0.18, 1);
    mk(L("wall-inner"), "#8c8e99", dpi * 0.06, 2);
  }

  await applyLocal(wanted);
  aimFx = fxNext;
  // modo Exploração: põe as luzes do personagem na pose mais nova (pode ter andado durante o redesenho)
  if (explore) {
    // a camada do modo recebe a lista das luzes do personagem e as move a cada quadro
    const list = aimFx.get(explore.id) || [];
    const sig = JSON.stringify(list);
    if (sig !== fxSentSig) { fxSentSig = sig; exploreFx(list, settings.coneTurn || 0); }
    if (livePose && livePose.id === explore.id) renderPose = { x: livePose.x, y: livePose.y };
  } else fxSentSig = "";
  // paredes/portas mudaram: a camada do modo Exploração atualiza a colisão
  const bsig = block.map((q) => `${R(q.ax)},${R(q.ay)},${R(q.bx)},${R(q.by)}`).join(";") + JSON.stringify([settings.collide, settings.walkSpeed, settings.coneTurn, settings.camEdge]);
  if (bsig !== lastBlockSig) { lastBlockSig = bsig; exploreGeoChanged(); }
  // próxima troca de uma luz piscando: redesenha nesse instante
  clearTimeout(blinkTimer);
  blinkTimer = Number.isFinite(blinkNext) ? setTimeout(request, Math.max(30, blinkNext + 15)) : null;
  return animating;
}

// Só manda ao Owlbear o que mudou (itens iguais não são tocados: nada pisca enquanto o token se move).
// "Fast update" do Owlbear só aplica posição/rotação: qualquer outra mudança (raio, tipo da luz, cor, pontos)
// vai por atualização normal — senão o Owlbear ignora (ex.: mudar a visão no escuro não fazia efeito).
// Cada item pode dizer em "sval" a parte que não é posição; sem sval, tudo conta como "não é posição".
async function applyLocal(wanted) {
  const del = [...have.keys()].filter((id) => !wanted.has(id) || have.get(id).type !== wanted.get(id).type);
  if (del.length) {
    await OBR.scene.local.deleteItems(del);
    for (const id of del) have.delete(id);
  }
  const add = [];
  const fast = new Map(), full = new Map();
  for (const [id, w] of wanted) {
    const h = have.get(id);
    const sv = w.sval ?? w.val;
    if (!h) { add.push(w.build()); have.set(id, { type: w.type, val: w.val, sval: sv }); }
    // luz do personagem no modo Exploração: posição e giro são do caminho rápido (quadro a quadro);
    // o redesenho não mexe neles (senão a luz voltava para uma posição velha e dava "tranco")
    else if (w.type.endsWith("-x")) {
      if (sv !== h.sval) { full.set(id, w.patch); h.val = w.val; h.sval = sv; }
    }
    else if (w.val !== h.val) {
      (sv === h.sval ? fast : full).set(id, w.patch);
      h.val = w.val; h.sval = sv;
    }
  }
  if (fast.size) await OBR.scene.local.updateItems([...fast.keys()], (ds) => { for (const d of ds) fast.get(d.id)(d); }, true);
  if (full.size) await OBR.scene.local.updateItems([...full.keys()], (ds) => { for (const d of ds) full.get(d.id)(d); });
  if (add.length) await OBR.scene.local.addItems(add);
}

async function clearLocal() {
  try {
    const old = await OBR.scene.local.getItems((i) => i.id.startsWith(`${ID}/local/`));
    if (old.length) await OBR.scene.local.deleteItems(old.map((i) => i.id));
  } catch {}
  have.clear();
  resetTools();
}

// ======================================================================
// Pedidos de jogadores (só o mestre processa; o pedido diz o estado desejado, então 2 mestres não brigam)
// ======================================================================
async function onDoorRequest(e) {
  if (role !== "GM") return;
  const { door, p, player, req, ctrl } = e.data || {};
  const reply = (ok, reason) => OBR.broadcast.sendMessage(CHANNEL_REPLY, { req, player, ok, reason }, { destination: "REMOTE" }).catch(() => {});
  // jogador apertou um interruptor/botão
  if (typeof ctrl === "string") {
    const it = ctrls.find((i) => i.id === ctrl);
    const k = it && normCtrl(it.metadata[CTRL_KEY]);
    if (!k || !k.group || !groups[k.group]) return reply(false, "noctrl");
    const reach = reachUnits(settings, scale);
    if (reach > 0) {
      const mine = tokens.filter((t) => isMine(t, player));
      if (!mine.length) return reply(false, "notoken");
      const d = Math.min(...mine.map((t) => Math.hypot(t.position.x - it.position.x, t.position.y - it.position.y)));
      if (d > toPx(reach, scale, dpi) * 1.5 + dpi * 0.5) return reply(false, "ctrlfar");
    }
    try { await toggleGroup(k.group); reply(true); }
    catch (err) { console.error("[Névoa] interruptor (pedido)", err); reply(false, "error"); }
    return;
  }
  if (typeof door !== "string" || typeof p !== "number") return;
  if (!doorMap[door]) return reply(false, "nodoor");
  const cfg = normDoor(doorMap[door]);
  if (doorGroup(cfg, groups)) return reply(false, "button");
  if (Math.abs(cfg.p - p) < 1e-3) return reply(true);
  if (cfg.locked) return reply(false, "locked");
  const ends = doorEndsOf(cfg);
  const reach = reachUnits(settings, scale);
  if (reach > 0 && ends) {
    const d = reachDistance(tokens, player, ends);
    if (d === Infinity) return reply(false, "notoken");
    if (d > toPx(reach, scale, dpi) * 1.5) return reply(false, "far");
  }
  try { await setDoor(door, { p }); reply(true); }
  catch (err) { console.error("[Névoa] porta (pedido)", err); reply(false, "error"); }
}

// ======================================================================
// Colisão: o Owlbear só avisa a posição do token ao soltar. Se o caminho do token (da posição anterior
// até a nova) cruza uma parede ou a folha de uma porta, ele para encostado nela. Quem moveu o token é
// quem corrige (cada jogador os seus); o mestre atravessa.
// ======================================================================
const blockedMove = (A, B, r, segs = lastBlock) => blockedMoveC(A, B, r, segs);
function checkMoves() {
  const fixes = new Map();
  for (const it of tokens) {
    const prev = prevPos.get(it.id), now = it.position;
    prevPos.set(it.id, { x: now.x, y: now.y });
    if (!prev || (prev.x === now.x && prev.y === now.y)) continue;
    if (!settings.collide || role === "GM" || it.lastModifiedUserId !== myId) continue;
    if (explore?.id === it.id) continue;   // modo Exploração: a camada já não deixa atravessar paredes
    const stop = blockedMove(prev, now, Math.min(halfExtent(it, dpi) * 0.5, dpi * 0.4));
    if (stop) { fixes.set(it.id, stop); prevPos.set(it.id, stop); }
  }
  if (fixes.size) {
    OBR.scene.items.updateItems([...fixes.keys()], (ds) => { for (const d of ds) d.position = fixes.get(d.id); })
      .catch((e) => console.error("[Névoa] colisão", e));
  }
}

// ======================================================================
async function startScene() {
  sceneOn = true;
  await clearLocal();
  anim.clear();
  const [items, md, gdpi, sc] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.getMetadata(), OBR.scene.grid.getDpi(), getScale()]);
  classify(items);
  settings = normSettings(md[SETTINGS_KEY]);
  doorMap = md[DOORS_KEY] || {};
  groups = md[GROUPS_KEY] || {};
  dpi = gdpi;
  scale = sc;
  prevPos.clear();
  for (const t of tokens) prevPos.set(t.id, { ...t.position });
  live.clear();
  migrateDoors();
  fixCtrlImages();
  syncFogEngine();
  request();
}

// A "prévia da névoa" do próprio Owlbear não é exposta oficialmente às extensões. Tentativa: se a ferramenta
// Névoa guardar o estado da prévia nos metadados dela, a extensão acompanha (prévia ligada = visão dos jogadores).
// Se não der para ler, vale o botão 👁 que a extensão põe na barra da Névoa.
function watchFogPreview(setView) {
  let last;
  const tick = async () => {
    if (role !== "GM") return;
    try {
      const md = await OBR.tool.getMetadata(FOG_TOOL);
      if (!md || typeof md !== "object") return;
      const key = Object.keys(md).find((k) => /preview/i.test(k) && typeof md[k] === "boolean");
      if (!key) return;
      const on = md[key];
      if (last === undefined) { last = on; if (!on) return; }
      if (on === last) return;
      last = on;
      setView(on ? PARTY : null);
    } catch {}
  };
  setInterval(tick, 1000);
}

OBR.onReady(async () => {
  role = await OBR.player.getRole();
  myId = await OBR.player.getId();
  selection = (await OBR.player.getSelection().catch(() => [])) || [];
  // Ferramentas e menus isolados: uma falha aqui não pode derrubar as luzes.
  const selectDoor = (id) => {
    selDoor = id || null;
    try { if (selDoor) localStorage.setItem(SEL_DOOR, selDoor); else localStorage.removeItem(SEL_DOOR); } catch {}
    OBR.broadcast.sendMessage(SEL_DOOR, { id: selDoor }, { destination: "LOCAL" }).catch(() => {});
    if (selDoor && role === "GM") {
      OBR.player.deselect().catch(() => {});   // a porta toma o lugar do item selecionado no editor
      OBR.action.open().catch(() => {});       // abre o painel com o editor da porta
    }
    request();
  };
  // prévia do mestre: "" = tudo, PARTY = visão dos jogadores, id = um jogador
  const setView = (v) => {
    gmView = v || null;
    try { if (gmView) localStorage.setItem(VIEW_KEY, gmView); else localStorage.removeItem(VIEW_KEY); } catch {}
    OBR.broadcast.sendMessage(VIEW_KEY, { v: gmView }, { destination: "LOCAL" }).catch(() => {});
    request();
  };
  try {
    await setupTools(() => ({ walls, srcs, tokens, doorMap, dpi, scale, role, myId, settings, geo: lastDoorGeo, selDoor, groups, ctrls, linkSrc, gmView }),
      { setLive, selectDoor, setShowEdges: (v) => { showEdges = !!v; request(); }, setLinkSrc: (id) => { linkSrc = id || null; request(); },
        setDoom: (id) => { if (doomDoor !== (id || null)) { doomDoor = id || null; request(); } }, setView });
  } catch (e) { console.error("[Névoa] ferramentas", e); }
  try { await setupMenus(); } catch (e) { console.error("[Névoa] menus", e); }
  try {
    await setupExplore(() => ({ walls, srcs, tokens, dpi, scale, role, myId, settings, geo: lastDoorGeo, groups, ctrls, selection }), {
      setExplore: (v) => { explore = v || null; if (!explore) livePose = null; request(); },
      setHover: (id) => { if (hoverDoor !== (id || null)) { hoverDoor = id || null; request(); } },
      setPose,
      blockSegs: () => lastBlock.map((s) => ({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by })),
    });
  } catch (e) { console.error("[Névoa] exploração", e); }

  OBR.broadcast.onMessage(CHANNEL, onDoorRequest);
  // porta sendo empurrada por outro jogador: mostra em tempo real
  OBR.broadcast.onMessage(DOOR_LIVE, (e) => {
    const ds = e.data?.doors;
    if (ds && typeof ds === "object") for (const [id, p] of Object.entries(ds)) if (typeof p === "number") setLive(id, p, false);
  });
  // mira de outro jogador no modo Exploração (lanterna/visão girando ao vivo)
  OBR.broadcast.onMessage(AIM_LIVE, (e) => { const d = e.data || {}; if (typeof d.id === "string" && typeof d.rel === "number") remoteAim(d.id, d.rel); });
  OBR.broadcast.onMessage(SEL_DOOR, (e) => { selDoor = e.data?.id || null; request(); });
  OBR.broadcast.onMessage(VIEW_KEY, (e) => { gmView = e.data?.v || null; request(); });
  // jogadores na sala (prévia "visão dos jogadores")
  const setParty = (ps) => { partyIds = new Set((ps || []).filter((p) => p.role !== "GM").map((p) => p.id)); request(); };
  OBR.party.getPlayers().then(setParty).catch(() => {});
  OBR.party.onChange(setParty);
  watchFogPreview(setView);
  OBR.scene.items.onChange((items) => { classify(items); checkMoves(); migrateDoors(); fixCtrlImages(); syncFogEngine(); request(); });
  OBR.scene.fog.onChange?.(() => syncFogEngine());
  OBR.scene.onMetadataChange((md) => { settings = normSettings(md[SETTINGS_KEY]); doorMap = md[DOORS_KEY] || {}; groups = md[GROUPS_KEY] || {}; syncFogEngine(); request(); });
  OBR.scene.grid.onChange(async (g) => { dpi = g.dpi; scale = await getScale(); request(); });
  OBR.player.onChange((p) => {
    role = p.role; selection = p.selection || [];
    if (selection.length && selDoor) selectDoor(null);   // selecionou um token/objeto: larga a porta
    migrateDoors(); request();
  });
  // prévia do mestre (escolhida no painel, que grava no localStorage deste computador)
  globalThis.addEventListener?.("storage", (e) => {
    if (e.key === VIEW_KEY) { gmView = readView(); request(); }
    if (e.key === SEL_DOOR) { selDoor = readSel(); request(); }
  });
  OBR.scene.onReadyChange(async (ready) => {
    if (ready) await startScene();
    else { sceneOn = false; have.clear(); anim.clear(); }
  });

  try { if (await OBR.scene.isReady()) await startScene(); } catch (e) { console.error("[Névoa] cena", e); }
});
