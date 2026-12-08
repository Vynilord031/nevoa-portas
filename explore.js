// Modo Exploração (parte do background): escolher o token, abrir/fechar a camada, E/F/R, balão "E", mão nas portas.
//
// Andar, mirar e a câmera rodam DENTRO da camada (explore-play.js): ela é uma janela da extensão em tela cheia,
// transparente, por cima do Owlbear. Lá o teclado é lido na hora (sem atraso de mensagens), os atalhos do Owlbear
// não disparam e o laço roda a cada quadro da tela. Ela manda para cá só o que precisa: posição (para o balão e o E),
// mira (para girar a lanterna e a visão na hora), as teclas E/F/R/Esc e o mouse sobre as portas.
import {
  OBR, buildLabel,
  ID, EXPLORE_TOOL, MODE_EXPLORE, EXPLORE_MSG, EXPLORE_SKIP, SRC_KEY, CTRL_KEY,
  isMine, ownedBy, normSrc, normCtrl, normGroup, halfExtent, reachUnits, toPx, distToSeg,
} from "./shared.js?v=302";
import { doorAt, doorAction, useCtrl, startHand, moveHand, endHand, handReach, clickUse, ctrlAt } from "./tools.js?v=302";

const INTRO_ID = `${ID}/explore-intro`;
const PLAY_ID = `${ID}/explore-play`;
const PROMPT_ID = `${ID}/local/explore-prompt`;
const MOVE_TOOL = "rodeo.owlbear.tool/move";
const url = (f) => new URL(f, import.meta.url).href;

let S = null;   // estado do background
let A = null;   // ações do background
const X = {
  on: false, tok: null, pos: null, timer: null,
  picking: false, preSel: null,
  eyes: false, prompt: null, promptBusy: false,
  drag: null, cursor: "",
  prevTool: MOVE_TOOL, leaving: null,
};

// ---------------------------------------------------------------- personagem
const isToken = (t) => t.layer === "CHARACTER" || t.layer === "MOUNT" || t.metadata?.[SRC_KEY] !== undefined;
function canDrive(t) {
  const s = S();
  if (s.role === "GM") return true;
  if (isMine(t, s.myId)) return true;
  return t.metadata?.[SRC_KEY] !== undefined && ownedBy(normSrc(t.metadata[SRC_KEY], s.scale), s.myId);
}
const curTok = () => S().tokens.find((t) => t.id === X.tok);

// Ao trocar de ferramenta o Owlbear tira a seleção. Então: usa o token que estava selecionado no momento do clique
// na ferramenta; jogador com um personagem só entra direto; senão o modo pede para clicar no token a controlar.
function chooseToken() {
  const s = S();
  const sel = [...(X.preSel || []), ...(s.selection || [])];
  X.preSel = null;
  const fromSel = sel.map((id) => s.tokens.find((t) => t.id === id && isToken(t) && canDrive(t))).find(Boolean);
  if (fromSel) return fromSel;
  if (s.role !== "GM") {
    const mine = s.tokens.filter((t) => isToken(t) && t.visible !== false && canDrive(t));
    if (mine.length === 1) return mine[0];
  }
  return null;
}
function startPicking() {
  X.picking = true;
  const any = S().tokens.some((t) => isToken(t) && canDrive(t));
  OBR.notification.show(any ? "🧭 Clique no token que você quer controlar (Esc cancela)."
    : "Você não tem personagem nesta cena. Mova o seu token uma vez (ou peça ao mestre para marcá-lo como seu).", any ? "INFO" : "WARNING");
  if (!any) { X.picking = false; leaveTool(); }
}
function tokenAt(ev) {
  const s = S();
  const t = ev.target && s.tokens.find((x) => x.id === ev.target.id);
  if (t && isToken(t)) return t;
  const q = ev.pointerPosition;
  let best = null, bd = Infinity;
  for (const x of s.tokens) {
    if (!isToken(x) || x.visible === false) continue;
    const d = Math.hypot(x.position.x - q.x, x.position.y - q.y);
    if (d <= Math.max(halfExtent(x, s.dpi), s.dpi * 0.4) && d < bd) { bd = d; best = x; }
  }
  return best;
}
async function pickClick(ev) {
  const t = tokenAt(ev);
  if (!t) return OBR.notification.show("Clique em cima de um token para controlá-lo.", "INFO");
  if (!canDrive(t)) return OBR.notification.show("Esse token não é seu. Clique no seu personagem.", "WARNING");
  X.picking = false;
  await enter(t);
}

// ---------------------------------------------------------------- entrar / sair
let enterBusy = false;
async function enter(tok) {
  if (X.on || enterBusy) return;
  enterBusy = true;
  try {
    if (!tok) tok = chooseToken();
    if (!tok) { startPicking(); return; }
    X.picking = false;
    X.on = true; X.tok = tok.id; X.pos = { ...tok.position }; X.eyes = false; X.drag = null; X.cursor = "";
    A.setExplore({ id: tok.id });
    OBR.action.close().catch(() => {});   // painel fechado: mais tela para o jogo
    // a camada pede os dados ("ready") quando carregar
    await OBR.modal.open({ id: PLAY_ID, url: url("explore-play.html?v=302"), fullScreen: true, hideBackdrop: true, hidePaper: true });
    clearInterval(X.timer);
    X.timer = setInterval(() => { if (X.on) updatePrompt(); }, 100);
  } catch (e) { console.warn("[Névoa] exploração: camada", e); }
  finally { enterBusy = false; }
}

// dados que a camada precisa para andar sozinha (colisão, velocidade, mira)
function initData() {
  const s = S(), tok = curTok();
  if (!tok) return null;
  const src = tok.metadata[SRC_KEY] !== undefined ? normSrc(tok.metadata[SRC_KEY], s.scale) : null;
  return {
    t: "init", tok: tok.id, pos: tok.position, rot: tok.rotation || 0, aimRel: src ? src.aimRel : 0, hasSrc: !!src,
    r: Math.min(halfExtent(tok, s.dpi) * 0.5, s.dpi * 0.4), dpi: s.dpi, scale: s.scale, settings: s.settings,
    segs: A.blockSegs(), eyes: X.eyes,
  };
}
export function exploreGeoChanged() {   // paredes/portas mudaram: a camada atualiza a colisão
  if (X.on) toPlay({ t: "geo", segs: A.blockSegs(), settings: S().settings });
}
// luzes do personagem (brilho, lanterna, visão, máscara do cone): a camada as move a cada quadro
let lastFx = null;
export function exploreFx(list, turn) {
  lastFx = { t: "fx", list, turn };
  if (X.on) toPlay(lastFx);
}

async function exit() {
  X.picking = false;
  if (!X.on) return;
  X.on = false;
  clearInterval(X.timer); X.timer = null;
  if (X.drag?.hand) endHand();
  X.drag = null;
  setPrompt(null);
  A.setExplore(null);
  A.setHover(null);
  toPlay({ t: "bye" });   // a camada grava a posição final e para
  setTimeout(() => OBR.modal.close(PLAY_ID).catch(() => {}), 250);
}
async function leaveTool() {
  try { if ((await OBR.tool.getActiveTool()) === EXPLORE_TOOL) await OBR.tool.activateTool(X.prevTool || MOVE_TOOL); } catch {}
}
const toPlay = (d) => OBR.broadcast.sendMessage(EXPLORE_MSG, d, { destination: "LOCAL" }).catch(() => {});

// ---------------------------------------------------------------- mouse sobre as portas (posições já no mapa)
function hoverAt(w) {
  const g = doorAt(w);
  const door = g && !g.cfg.locked && !g.grp && handReach(w) ? g : null;
  A.setHover(door ? door.id : null);
  setCursor(door ? "grab" : ctrlAt({ pointerPosition: w }) ? "pointer" : "crosshair");
}
function setCursor(c) { if (c !== X.cursor) { X.cursor = c; toPlay({ t: "cursor", c }); } }
async function mouseDown(w) {
  if (X.eyes) return;
  const g = doorAt(w);
  const hand = !!(g && !g.cfg.locked && !g.grp && handReach(w));
  X.drag = { w, hand };
  if (hand) { setCursor("grabbing"); await startHand(w); }
}
function mouseDrag(w) { if (X.drag?.hand) moveHand(w); }
async function mouseUp(w, moved) {
  const d = X.drag;
  X.drag = null;
  if (!d) return;
  if (d.hand) { await endHand(); X.cursor = ""; }
  if (!moved && !X.eyes) clickUse({ pointerPosition: w, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false });
}

// ---------------------------------------------------------------- E: o que está ao alcance
export function nearestUse(st, pos, lim) {
  let best = null;
  for (const g of st.geo) {
    const d = distToSeg(pos.x, pos.y, g.ends.a.x, g.ends.a.y, g.ends.b.x, g.ends.b.y);
    if (d > lim || (best && d >= best.d)) continue;
    const mid = { x: (g.ends.a.x + g.ends.b.x) / 2, y: (g.ends.a.y + g.ends.b.y) / 2 };
    const open = Math.abs(g.p) > 0.05;
    const text = g.grp ? "🔘 Abre pelo botão" : g.cfg.locked ? "🔒 Trancada" : open ? "Fechar" : "Abrir";
    best = { kind: "door", g, d, at: mid, text, key: !g.grp && !g.cfg.locked };
  }
  for (const c of st.ctrls) {
    const d = Math.hypot(c.position.x - pos.x, c.position.y - pos.y);
    if (d > lim + halfExtent(c, st.dpi) * 0.5 || (best && d >= best.d)) continue;
    const k = normCtrl(c.metadata[CTRL_KEY]);
    const on = !!normGroup(st.groups[k.group]).on;
    const text = k.kind === "button" ? "Apertar" : on ? "Desligar" : "Ligar";
    best = { kind: "ctrl", it: c, d, at: { x: c.position.x, y: c.position.y - halfExtent(c, st.dpi) }, text, key: true };
  }
  return best;
}
function useLimit() {
  const s = S();
  const reach = reachUnits(s.settings, s.scale);
  const tok = curTok();
  const ext = tok ? halfExtent(tok, s.dpi) * 0.5 : 0;
  return (reach > 0 ? toPx(reach, s.scale, s.dpi) : s.dpi * 2) + ext;
}
async function interact() {
  if (X.eyes || !X.pos) return;
  const n = nearestUse(S(), X.pos, useLimit());
  if (!n) return OBR.notification.show("Nada para usar aqui perto.", "INFO");
  if (n.kind === "door") return doorAction(n.g, {}, { ...X.pos });
  return useCtrl(n.it);
}

// ---------------------------------------------------------------- balão "E" (aparece suave perto da porta/interruptor)
let promptWant = null;
function updatePrompt() {
  const n = X.eyes || !X.pos ? null : nearestUse(S(), X.pos, useLimit());
  const s = S();
  const want = n ? { k: `${n.kind}:${n.kind === "door" ? n.g.id : n.it.id}`, text: n.key ? `E  ${n.text}` : n.text,
    at: { x: n.at.x, y: n.at.y - s.dpi * 0.35 } } : null;
  setPrompt(want);
}
function setPrompt(w) {
  const same = (a, b) => (a && b ? a.k === b.k && a.text === b.text && Math.abs(a.at.x - b.at.x) < 1 && Math.abs(a.at.y - b.at.y) < 1 : a === b);
  if (same(w, X.prompt) && !promptWant) return;
  promptWant = { w };
  pumpPrompt();
}
async function pumpPrompt() {
  if (X.promptBusy) return;
  X.promptBusy = true;
  try {
    while (promptWant) {
      const { w } = promptWant;
      promptWant = null;
      const cur = X.prompt;
      if (cur && (!w || w.k !== cur.k || w.text !== cur.text)) {
        X.prompt = null;
        await OBR.scene.local.deleteItems([PROMPT_ID]).catch(() => {});
      }
      if (!w) continue;
      if (X.prompt) {
        await OBR.scene.local.updateItems([PROMPT_ID], (ds) => { for (const d of ds) d.position = w.at; }, true).catch(() => {});
        X.prompt = w;
        continue;
      }
      const dpi = S().dpi;
      const lab = buildLabel().id(PROMPT_ID).plainText(w.text).position({ x: w.at.x, y: w.at.y + dpi * 0.15 })
        .fontSize(18).fontWeight(700).fillColor("#ffe9b0").fillOpacity(0)
        .backgroundColor("#15161f").backgroundOpacity(0).cornerRadius(10).padding(8)
        .pointerDirection("DOWN").pointerWidth(12).pointerHeight(8)
        .layer("POINTER").locked(true).disableHit(true).build();
      await OBR.scene.local.addItems([lab]);
      X.prompt = w;
      for (let i = 1; i <= 6; i++) {   // surge suave: sobe um pouco e aparece
        await new Promise((r) => setTimeout(r, 30));
        if (X.prompt !== w || promptWant) break;
        const f = i / 6, e = 1 - (1 - f) * (1 - f);
        await OBR.scene.local.updateItems([PROMPT_ID], (ds) => {
          for (const d of ds) {
            d.position = { x: w.at.x, y: w.at.y + dpi * 0.15 * (1 - e) };
            d.text.style.fillOpacity = e;
            d.style.backgroundOpacity = 0.88 * e;
          }
        }).catch(() => {});
      }
    }
  } catch (e) { console.warn("[Névoa] balão", e); }
  finally { X.promptBusy = false; }
}

// ---------------------------------------------------------------- F: lanterna · R: olhos
async function toggleFlash() {
  const tok = curTok();
  if (!tok) return;
  const raw = tok.metadata[SRC_KEY];
  const cur = raw !== undefined ? normSrc(raw, S().scale) : null;
  if (!cur || !(cur.flash.radius > 0) || (!cur.flash.on && raw?.flash === undefined)) {
    return OBR.notification.show("Este personagem não tem lanterna. O mestre cria uma em 🎯 Selecionado › 🔦 Lanterna.", "INFO");
  }
  const on = !cur.flash.on;
  try {
    await OBR.scene.items.updateItems([tok.id], (ds) => {
      for (const d of ds) { const m = d.metadata[SRC_KEY] || {}; d.metadata[SRC_KEY] = { ...m, flash: { ...(m.flash || {}), on } }; }
    });
  } catch (e) { console.warn("[Névoa] lanterna", e); OBR.notification.show("Não consegui mexer na lanterna.", "WARNING"); }
}
function toggleEyes() {
  X.eyes = !X.eyes;
  A.setExplore({ id: X.tok, eyes: X.eyes });
  toPlay({ t: "eyes", on: X.eyes });   // a camada anima as pálpebras e para de andar
}

function keyDown(code) {
  if (code === "KeyE") interact();
  else if (code === "KeyF") toggleFlash();
  else if (code === "KeyR") toggleEyes();
  else if (code === "Escape") { if (X.eyes) toggleEyes(); else { exit(); leaveTool(); } }
}

// ---------------------------------------------------------------- registro
export async function setupExplore(getState, actions) {
  S = getState;
  A = actions;
  const icon = url("walk.svg");
  await OBR.tool.create({
    id: EXPLORE_TOOL,
    icons: [{ icon, label: "Modo Exploração (WASD, mouse mira, E usa, F lanterna, R olhos, Esc sai)" }],
    defaultMode: MODE_EXPLORE,
    async onClick() {
      // guarda a seleção agora: ao trocar de ferramenta o Owlbear tira a seleção
      X.preSel = (await OBR.player.getSelection().catch(() => [])) || [];
      let skip = false;
      try { skip = localStorage.getItem(EXPLORE_SKIP) === "1"; } catch {}
      if (skip) return true;
      OBR.modal.open({ id: INTRO_ID, url: url("explore-intro.html?v=302"), width: 460, height: 520 }).catch(() => {});
      return false;
    },
  });
  await OBR.tool.createMode({
    id: MODE_EXPLORE,
    icons: [{ icon, label: "Explorar", filter: { activeTools: [EXPLORE_TOOL] } }],
    cursors: [{ cursor: "pointer" }],
    onActivate() {
      clearTimeout(X.leaving); X.leaving = null;
      if (!X.on) enter();
    },
    onDeactivate() {
      clearTimeout(X.leaving);
      X.leaving = setTimeout(() => { X.leaving = null; exit(); }, 300);
    },
    // só valem antes da camada abrir (escolhendo o token)
    onToolClick(_, ev) { if (X.picking && !X.on) pickClick(ev); return false; },
    onKeyDown(_, ev) { if (X.picking && !X.on && ev.key === "Escape") { X.picking = false; leaveTool(); } },
  });
  OBR.tool.onToolChange((t) => { if (t !== EXPLORE_TOOL) X.prevTool = t; });
  OBR.broadcast.onMessage(EXPLORE_MSG, async (e) => {
    const d = e.data || {};
    if (d.t === "go") {
      if (!X.preSel?.length) X.preSel = (await OBR.player.getSelection().catch(() => [])) || [];
      OBR.tool.activateTool(EXPLORE_TOOL).catch(() => {});
      return;
    }
    if (!X.on) return;
    if (d.t === "ready") { const i = initData(); if (i) { toPlay(i); if (lastFx) toPlay(lastFx); } }
    else if (d.t === "pose") { X.pos = { x: d.x, y: d.y }; if (typeof d.rel === "number") A.setPose(X.tok, X.pos, d.rel); }
    else if (d.t === "key") keyDown(d.code);
    else if (d.t === "exit") { exit(); leaveTool(); }
    else if (d.t === "hover") { if (!X.drag) hoverAt({ x: d.x, y: d.y }); }
    else if (d.t === "mdown") mouseDown({ x: d.x, y: d.y });
    else if (d.t === "mdrag") mouseDrag({ x: d.x, y: d.y });
    else if (d.t === "mup") mouseUp({ x: d.x, y: d.y }, !!d.moved);
  });
}
export const exploreState = () => X;
