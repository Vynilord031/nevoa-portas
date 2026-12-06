// Ferramenta "Névoa & Portas" (barra lateral do Owlbear), mão nas portas (ferramenta Apontar) e menus.
import {
  OBR, buildCurve, buildPointer, buildShape,
  ID, TOOL_ID, MODE_USE, MODE_DOOR, MODE_HAND, MODE_LINK, MODE_PICK, FOG_TOOL, ACTION_PREVIEW, PARTY, POINTER_TOOL,
  isMine, DOOR_DEFAULTS, doorRange, isSwingLike, doorPAt, editDoors, setDoor, newDoorId,
  reachDistance, reachUnits, toPx, requestDoor, REJECT_MSG,
  wallSegments, distToSeg, projectOnSeg,
  CTRL_KEY, SRC_KEY, normCtrl, normGroup, normSrc, pressCtrl, toggleGroup, halfExtent, newGroup,
} from "./shared.js?v=295";

const PREVIEW_ID = `${ID}/local/preview`;
const DOOR_COLOR = "#ff9f1a";

let S = null;          // () => estado atual do background
let A = null;          // ações do background: setLive(id, p), selectDoor(id)
let draft = null;      // porta sendo criada

export function resetTools() { draft = null; previewHas = false; endHand(); }

// ---------------------------------------------------------------- paredes = bordas da névoa do Owlbear
function wallSegs() { return S().walls.flatMap(wallSegments); }

// Ponto para porta: precisa estar sobre uma borda da névoa do Owlbear (null se não houver parede perto).
// Gruda na esquina da grade se ela cair na parede. Alt = sem a grade (mas continua na parede).
async function snapDoor(p, free) {
  const dpi = S().dpi;
  let best = null, bd = dpi * 0.6;
  for (const s of wallSegs()) {
    const q = projectOnSeg(p.x, p.y, s);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = { x: q.x, y: q.y, seg: s }; }
  }
  if (!best || free) return best;
  const g = await OBR.scene.grid.snapPosition({ x: best.x, y: best.y }, 1, true, false);
  if (distToSeg(g.x, g.y, best.seg.ax, best.seg.ay, best.seg.bx, best.seg.by) < 1 && Math.hypot(g.x - p.x, g.y - p.y) < dpi * 0.35)
    return { x: g.x, y: g.y, seg: best.seg };
  return best;
}

// ---------------------------------------------------------------- prévia (serializada)
let previewWant = null, previewBusy = false, previewHas = false;
function preview(pts, color) {
  previewWant = { pts: pts.map((p) => ({ x: p.x, y: p.y })), color };
  pump();
}
function clearPreview() { previewWant = { pts: [] }; pump(); }
async function pump() {
  if (previewBusy) return;
  previewBusy = true;
  try {
    while (previewWant) {
      const { pts, color } = previewWant;
      previewWant = null;
      if (pts.length < 2) {
        if (previewHas) { previewHas = false; await OBR.scene.local.deleteItems([PREVIEW_ID]).catch(() => {}); }
        continue;
      }
      const o = pts[0];
      const rel = pts.map((p) => ({ x: p.x - o.x, y: p.y - o.y }));
      if (previewHas) {
        await OBR.scene.local.updateItems([PREVIEW_ID], (ds) => { for (const d of ds) { d.position = o; d.points = rel; d.style.strokeColor = color; } });
      } else {
        const dpi = S().dpi;
        const c = buildCurve().id(PREVIEW_ID).points(rel).position(o).tension(0).closed(false)
          .fillOpacity(0).strokeColor(color).strokeWidth(Math.max(2, dpi * 0.06))
          .strokeDash([dpi * 0.1, dpi * 0.08]).layer("POINTER").locked(true).disableHit(true).build();
        await OBR.scene.local.addItems([c]);
        previewHas = true;
      }
    }
  } catch (e) { console.error("[Névoa] prévia", e); }
  finally { previewBusy = false; }
}

// ---------------------------------------------------------------- marcador: onde a porta vai encaixar (por cima da névoa)
const MARK_ID = `${ID}/local/door-mark`;
let markWant, markBusy = false, markHas = false;
function mark(p) { markWant = p ? { x: p.x, y: p.y } : null; markPump(); }
async function markPump() {
  if (markBusy) return;
  markBusy = true;
  try {
    while (markWant !== undefined) {
      const p = markWant;
      markWant = undefined;
      if (!p) { if (markHas) { markHas = false; await OBR.scene.local.deleteItems([MARK_ID]).catch(() => {}); } continue; }
      const sz = S().dpi * 0.28;
      const pos = { x: p.x - sz / 2, y: p.y - sz / 2 };
      if (markHas) await OBR.scene.local.updateItems([MARK_ID], (ds) => { for (const d of ds) d.position = pos; });
      else {
        await OBR.scene.local.addItems([buildShape().id(MARK_ID).shapeType("CIRCLE").width(sz).height(sz).position(pos)
          .fillColor(DOOR_COLOR).fillOpacity(0.5).strokeColor("#ffffff").strokeWidth(Math.max(1, S().dpi * 0.02))
          .layer("POINTER").locked(true).disableHit(true).build()]);
        markHas = true;
      }
    }
  } catch (e) { console.error("[Névoa] marcador", e); }
  finally { markBusy = false; }
}

// ---------------------------------------------------------------- criação (sem desenho: vai nos dados da cena)
const NOT_LINKED = REJECT_MSG.notoken;
const NO_WALL = "A porta precisa ficar sobre uma parede: uma borda da névoa do Owlbear (ferramenta Névoa). Desenhe a névoa primeiro.";

async function createDoor(a, b) {
  const dpi = S().dpi;
  if (!a?.seg || !b) return OBR.notification.show(NO_WALL, "WARNING");
  if (Math.hypot(b.x - a.x, b.y - a.y) < dpi * 0.2) {
    OBR.notification.show("Porta muito curta. Clique no início e no fim do vão.", "WARNING");
    return;
  }
  const id = newDoorId();
  await editDoors((ds) => { ds[id] = { ...DOOR_DEFAULTS, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } }; });
  A.selectDoor(id);
}

// ---------------------------------------------------------------- portas: clique
export function doorAt(p, tol = 0.45) {
  const { geo, dpi } = S();
  let best = null, bd = dpi * tol;
  for (const g of geo) {
    const d = Math.min(
      distToSeg(p.x, p.y, g.panel.hx, g.panel.hy, g.panel.ex, g.panel.ey),
      distToSeg(p.x, p.y, g.ends.a.x, g.ends.a.y, g.ends.b.x, g.ends.b.y));
    if (d < bd) { bd = d; best = g; }
  }
  return best;
}

const myTokens = () => { const st = S(); return st.tokens.filter((it) => isMine(it, st.myId)); };

// Abre para o lado oposto de quem abre (empurrando), se a porta abre para os dois lados.
function openTarget(g, from) {
  if (Math.abs(g.saved) > 0.02) return 0;
  if (g.cfg.side !== "both") return 1;
  return doorPAt(g.cfg, from) > 0 ? -1 : 1;
}

async function useDoor(p, ev) {
  const g = doorAt(p);
  if (g) return doorAction(g, ev, p);
}
// abre/fecha a porta g (clique, ou tecla E no modo Exploração: from = posição do personagem)
export async function doorAction(g, ev, p) {
  const st = S();
  if (st.role === "GM") {
    if (ev.ctrlKey || ev.metaKey) return A.selectDoor(g.id);
    if (ev.shiftKey) {
      const locked = !g.cfg.locked;
      await setDoor(g.id, { locked });
      return OBR.notification.show(locked ? "Porta trancada." : "Porta destrancada.");
    }
    if (g.grp) return toggleGroup(g.cfg.group);   // porta de botão: o mestre aciona o grupo todo
    return requestDoor(g.id, openTarget(g, p));
  }
  if (g.grp) return OBR.notification.show(REJECT_MSG.button, "INFO");
  if (g.cfg.locked) return OBR.notification.show("Esta porta está trancada.", "WARNING");
  const reach = reachUnits(st.settings, st.scale);
  if (reach > 0 && !myTokens().length) return OBR.notification.show(NOT_LINKED, "WARNING");
  if (reach > 0 && reachDistance(st.tokens, st.myId, g.ends) > toPx(reach, st.scale, st.dpi))
    return OBR.notification.show("Seu personagem está longe demais desta porta.", "WARNING");
  const me = myTokens()[0];
  return requestDoor(g.id, openTarget(g, me ? me.position : p));
}

// ---------------------------------------------------------------- interruptores e botões
// Item clicado (o Owlbear manda em ev.target) ou o controle mais perto do ponteiro.
export function ctrlAt(ev) {
  const t = ev.target;
  if (t && t.metadata?.[CTRL_KEY] !== undefined) return t;
  const { ctrls, dpi } = S(), q = ev.pointerPosition;
  let best = null, bd = Infinity;
  for (const c of ctrls) {
    const d = Math.hypot(c.position.x - q.x, c.position.y - q.y);
    if (d <= Math.max(halfExtent(c, dpi), dpi * 0.3) && d < bd) { bd = d; best = c; }
  }
  return best;
}
export async function useCtrl(it) {
  const st = S();
  if (st.role !== "GM") {
    const reach = reachUnits(st.settings, st.scale);
    if (reach > 0) {
      const mine = myTokens();
      if (!mine.length) return OBR.notification.show(NOT_LINKED, "WARNING");
      const d = Math.min(...mine.map((t) => Math.hypot(t.position.x - it.position.x, t.position.y - it.position.y)));
      if (d > toPx(reach, st.scale, st.dpi) + st.dpi * 0.5) return OBR.notification.show(REJECT_MSG.ctrlfar, "WARNING");
    }
  }
  return pressCtrl(it.id);
}
// clique comum (ferramenta Portas e Apontar): interruptor/botão primeiro, depois porta
export function clickUse(ev) {
  const c = ctrlAt(ev);
  if (c) { useCtrl(c); return true; }
  if (doorAt(ev.pointerPosition)) { useDoor(ev.pointerPosition, ev); return true; }
  return false;
}

// ---------------------------------------------------------------- mão: o pointer empurra/puxa a porta em tempo real
// Só alcança portas se o ponteiro estiver perto (distância do menu) de um personagem do jogador. Mestre: livre.
let hand = null;   // { last, grab, changed: Map, ptr: [update, stop] | null, far }

export function handReach(q) {
  const st = S();
  if (st.role === "GM") return true;
  const reach = reachUnits(st.settings, st.scale);
  if (!(reach > 0)) return true;
  const lim = toPx(reach, st.scale, st.dpi);
  return myTokens().some((it) => Math.hypot(it.position.x - q.x, it.position.y - q.y) <= lim);
}

const clampP = (cfg, p) => { const [lo, hi] = doorRange(cfg); return Math.max(lo, Math.min(hi, p)); };
const curP = (g) => (hand?.changed.has(g.id) ? hand.changed.get(g.id) : g.p);

function moveDoor(g, p) {
  p = clampP(g.cfg, p);
  if (Math.abs(p - curP(g)) < 1e-4) return;
  hand.changed.set(g.id, p);
  A.setLive(g.id, p);
}

export async function startHand(q) {
  await endHand();
  const me = { last: q, side: new Map(), changed: new Map(), ptr: null, far: false };
  hand = me;
  pushDoors(q);
  // ponteiro visível para todos, em tempo real (igual ao Apontar do Owlbear)
  try {
    const color = await OBR.player.getColor().catch(() => "#ffffff");
    const item = buildPointer().color(color).position(q).build();
    const ptr = await OBR.interaction.startItemInteraction(item);
    if (hand !== me) { ptr[1](); return; }
    me.ptr = ptr;
  } catch (e) { console.warn("[Névoa] ponteiro", e); }
}

export function moveHand(q) {
  if (!hand) return;
  hand.ptr?.[0]((d) => { d.position = q; });
  hand.last = q;
  pushDoors(q);
}

// A mão é um corpo redondo: onde encosta na folha, a folha gira para longe dela e fica encostada.
// Lembra de que lado da folha a mão estava, então mesmo um movimento rápido que "atravessa" empurra a porta junto.
function pushDoors(q) {
  if (!handReach(q)) {
    const st = S();
    if (!hand.far && st.role !== "GM" && st.geo.some((g) => Math.hypot(q.x - g.panel.hx, q.y - g.panel.hy) < g.panel.L * 1.3)) {
      hand.far = true;
      OBR.notification.show(myTokens().length ? "A mão só alcança portas perto do seu personagem." : NOT_LINKED, "INFO");
    }
    return;
  }
  const rr = S().dpi * 0.15;
  for (const g of S().geo) {
    if (g.cfg.locked || g.grp) continue;   // trancada / de botão: só pelo clique ou botão
    if (g.cfg.style === "slide") { dragSlide(g, q, rr); continue; }
    if (!isSwingLike(g.cfg)) continue;     // a que some: só pelo clique
    // folhas que a mão pode empurrar: porta comum = 1; dupla = 2 (cada metade com a dobradiça na sua ponta).
    // As duas folhas da dupla têm a mesma abertura, então empurrar uma abre as duas.
    const leaves = g.cfg.style === "double"
      ? (() => { const m = { x: (g.ends.a.x + g.ends.b.x) / 2, y: (g.ends.a.y + g.ends.b.y) / 2 };
          return [{ k: `${g.id}:0`, pn: g.panels[0], cfg: { ...g.cfg, a: g.ends.a, b: m, hinge: "a" } },
                  { k: `${g.id}:1`, pn: g.panels[1], cfg: { ...g.cfg, a: m, b: g.ends.b, hinge: "b" } }]; })()
      : [{ k: g.id, pn: g.panel, cfg: g.cfg }];
    for (const { k, pn, cfg } of leaves) {
      const h = { x: pn.hx, y: pn.hy }, L = pn.L;
      const d = Math.hypot(q.x - h.x, q.y - h.y);
      if (d > L + rr || d < L * 0.06) { hand.side.delete(k); continue; }
      const A = (cfg.angle * Math.PI) / 180;
      const m = Math.asin(Math.min(1, rr / d)) / A;   // meia-largura da mão, em "p"
      const pp = curP(g), pq = doorPAt(cfg, q);
      let s = hand.side.get(k);
      if (s === undefined) { s = Math.sign(pq - pp) || 1; hand.side.set(k, s); }
      const want = s > 0 ? pq - m : pq + m;
      const touching = s > 0 ? pp > want : pp < want;
      if (!touching) { if (Math.abs(pq - pp) > m) hand.side.set(k, Math.sign(pq - pp)); continue; }
      const got = clampP(g.cfg, want);
      moveDoor(g, got);
      // porta no batente/limite e a mão já passou inteira para o outro lado: agora está do outro lado
      if (Math.abs(got - want) > 1e-6 && (s > 0 ? pq + m < got : pq - m > got)) hand.side.set(k, -s);
      break;   // uma folha por movimento (na dupla, a outra acompanha)
    }
  }
}

// Porta deslizante: a mão "pega" a folha onde encostou e arrasta ao longo da parede (abre entrando na parede, fecha puxando de volta).
function dragSlide(g, q, rr) {
  const h = g.cfg.hinge === "b" ? g.ends.b : g.ends.a, o = g.cfg.hinge === "b" ? g.ends.a : g.ends.b;
  const L = Math.hypot(o.x - h.x, o.y - h.y);
  if (L < 1) return;
  const ux = (o.x - h.x) / L, uy = (o.y - h.y) / L;
  const t = (q.x - h.x) * ux + (q.y - h.y) * uy;            // posição da mão ao longo da parede
  const n = Math.abs((q.x - h.x) * uy - (q.y - h.y) * ux);  // distância da mão até a linha da parede
  const k = Math.abs(curP(g)) * L * 0.95;                    // quanto a folha já entrou na parede
  const band = rr + S().dpi * 0.1;
  let off = hand.side.get(g.id);
  if (off === undefined) {
    if (n > band || t < -k - rr || t > L - k + rr) return;   // não encostou na folha
    off = t + k;                                              // ponto da folha que a mão segurou
    hand.side.set(g.id, off);
  } else if (n > band * 2.5) { hand.side.delete(g.id); return; }   // afastou a mão da parede: solta
  moveDoor(g, (off - t) / (L * 0.95));
}

export async function endHand() {
  const h = hand;
  hand = null;
  if (!h) return;
  try { h.ptr?.[1](); } catch {}
  for (const [id, p] of h.changed) {
    const v = Math.abs(p) < 0.08 ? 0 : Math.round(p * 1000) / 1000;   // soltou quase no batente: fecha
    if (v !== p) A.setLive(id, v);
    await requestDoor(id, v);
  }
}

const handEvents = {
  async onToolDragStart(_, ev) { await startHand(ev.pointerPosition); },
  onToolDragMove(_, ev) { moveHand(ev.pointerPosition); },
  onToolDragEnd() { endHand(); },
  onToolDragCancel() { endHand(); },
  onDeactivate() { endHand(); },
};

// ---------------------------------------------------------------- modos
const icon = (f) => new URL(f, import.meta.url).href;
const gmMode = (id, file, label) => ({ id, icons: [{ icon: icon(file), label, filter: { activeTools: [TOOL_ID], roles: ["GM"] } }] });

// Portas (todos): clique abre/fecha; arrastar = mão que empurra a porta.
const useMode = () => ({
  id: MODE_USE,
  icons: [{ icon: icon("door.svg"), label: "Portas: clique abre/fecha · arraste para empurrar com a mão · mestre: Shift tranca, Ctrl seleciona, Delete apaga", filter: { activeTools: [TOOL_ID] } }],
  cursors: [{ cursor: "pointer" }],
  onToolClick(_, ev) {
    if (!clickUse(ev) && S().role === "GM" && S().selDoor) A.selectDoor(null);
    return false;
  },
  ...handEvents,
  async onKeyDown(_, ev) {
    const st = S();
    if (st.role !== "GM" || !st.selDoor) return;
    if (ev.key === "Escape") A.selectDoor(null);
    if (ev.key === "Delete" || ev.key === "Backspace") {
      const id = st.selDoor;
      A.selectDoor(null);
      await editDoors((ds) => { delete ds[id]; });
    }
  },
});

// Mão dentro da ferramenta Apontar do Owlbear: o ponteiro empurra as portas.
const pointerHandMode = () => ({
  id: MODE_HAND,
  icons: [{ icon: icon("door.svg"), label: "Mão: o ponteiro empurra e puxa as portas (perto do seu personagem)", filter: { activeTools: [POINTER_TOOL] } }],
  cursors: [{ cursor: "grab" }],
  ...handEvents,
  onToolClick(_, ev) {   // clique com o ponteiro: aperta interruptor/botão, ou abre/fecha a porta
    clickUse({ ...ev, ctrlKey: false, shiftKey: false, metaKey: false });
    return false;
  },
});

// Selecionar (mestre), dentro da ferramenta Névoa do Owlbear: clique seleciona a porta (abre o editor dela), uma
// luz/lâmpada ou um interruptor/botão. Delete apaga a porta selecionada; Esc solta. A seleção de formas da névoa
// continua no modo de seleção do próprio Owlbear.
function pickMode() {
  const srcAt = (ev) => {
    const t = ev.target;
    if (t && (t.metadata?.[SRC_KEY] !== undefined || t.metadata?.[CTRL_KEY] !== undefined)) return t;
    const { srcs, dpi } = S(), q = ev.pointerPosition;
    let best = null, bd = Infinity;
    for (const s of srcs) {
      const d = Math.hypot(s.position.x - q.x, s.position.y - q.y);
      if (d <= Math.max(halfExtent(s, dpi), dpi * 0.3) && d < bd) { bd = d; best = s; }
    }
    return best || ctrlAt(ev);
  };
  return {
    id: MODE_PICK,
    icons: [{ icon: icon("pick.svg"), label: "Névoa & Portas: selecionar porta, luz ou interruptor/botão (Delete apaga a porta)", filter: { activeTools: [FOG_TOOL], roles: ["GM"] } }],
    cursors: [{ cursor: "pointer" }],
    preventDrag: { dragging: false },
    async onToolClick(_, ev) {
      const g = doorAt(ev.pointerPosition);
      if (g) { A.selectDoor(g.id); return false; }
      const it = srcAt(ev);
      if (it) { A.selectDoor(null); await OBR.player.select([it.id]); OBR.action.open().catch(() => {}); return false; }
      A.selectDoor(null);
      await OBR.player.deselect().catch(() => {});
      return false;
    },
    async onKeyDown(_, ev) {
      const id = S().selDoor;
      if (ev.key === "Escape") A.selectDoor(null);
      if (id && (ev.key === "Delete" || ev.key === "Backspace")) {
        A.selectDoor(null);
        await editDoors((ds) => { delete ds[id]; });
        OBR.notification.show("Porta apagada.");
      }
    },
  };
}

// Linkar (mestre): clique num interruptor/botão para escolhê-lo; depois clique nas lâmpadas (interruptor) ou
// portas (botão) para pôr/tirar do grupo dele. Clique no vazio ou Esc solta.
function linkMode() {
  let src = null;   // { id, kind, group }
  const pick = (it) => {
    const k = normCtrl(it.metadata[CTRL_KEY]);
    src = { id: it.id, kind: k.kind, group: k.group };
    A.setLinkSrc(it.id);
    OBR.notification.show(k.kind === "switch"
      ? "Interruptor escolhido. Agora clique nas lâmpadas/luzes para ligar ou desligar do grupo dele."
      : "Botão escolhido. Agora clique nas portas para ligar ou desligar do grupo dele.");
  };
  const drop = () => { src = null; A.setLinkSrc(null); };
  const ensureGroup = async () => {
    if (src.group && S().groups[src.group]) return src.group;
    const gid = await newGroup(src.kind);
    await OBR.scene.items.updateItems([src.id], (ds) => { for (const d of ds) d.metadata[CTRL_KEY] = { ...normCtrl(d.metadata[CTRL_KEY]), group: gid }; });
    src.group = gid;
    return gid;
  };
  return {
    ...gmMode(MODE_LINK, "link.svg", "Linkar: clique num interruptor/botão e depois nas lâmpadas ou portas que ele controla (clique de novo para tirar) · Esc solta"),
    cursors: [{ cursor: "cell" }],
    preventDrag: { dragging: false },
    async onToolClick(_, ev) {
      const c = ctrlAt(ev);
      if (c) { if (src?.id === c.id) drop(); else pick(c); return false; }
      if (!src) { OBR.notification.show("Clique primeiro num interruptor ou botão (crie um em Cena › Interruptores e botões).", "INFO"); return false; }
      const gname = () => normGroup(S().groups[src.group]).name || "grupo";
      if (src.kind === "button") {
        const g = doorAt(ev.pointerPosition);
        if (!g) { drop(); return false; }
        const gid = await ensureGroup();
        const on = g.cfg.group !== gid;
        await editDoors((ds) => { if (ds[g.id]) ds[g.id] = { ...ds[g.id], group: on ? gid : "" }; });
        OBR.notification.show(on ? `Porta ligada a "${gname()}": agora só abre pelo botão.` : "Porta desligada do botão.");
        return false;
      }
      // interruptor: lâmpada clicada (item com luz)
      const t = ev.target && ev.target.metadata?.[SRC_KEY] !== undefined ? ev.target
        : S().srcs.find((s) => Math.hypot(s.position.x - ev.pointerPosition.x, s.position.y - ev.pointerPosition.y) <= Math.max(halfExtent(s, S().dpi), S().dpi * 0.3));
      if (!t) {
        if (ev.target) OBR.notification.show("Esse objeto ainda não tem luz. Selecione-o e crie uma luz (💡) primeiro.", "WARNING");
        else drop();
        return false;
      }
      const gid = await ensureGroup();
      const cur = normSrc(t.metadata[SRC_KEY], S().scale).group;
      const on = cur !== gid;
      await OBR.scene.items.updateItems([t.id], (ds) => { for (const d of ds) d.metadata[SRC_KEY] = { ...d.metadata[SRC_KEY], group: on ? gid : "" }; });
      OBR.notification.show(on ? `Luz ligada a "${gname()}".` : "Luz desligada do interruptor.");
      return false;
    },
    onKeyDown(_, ev) { if (ev.key === "Escape") drop(); },
    onDeactivate() { drop(); },
  };
}

// Porta: dois cliques OU arrastar sobre uma borda da névoa do Owlbear. Fora dela, não cria.
function doorMode() {
  const end = (a, p) => projectOnSeg(p.x, p.y, a.seg);   // o 2º ponto desliza pela mesma parede
  const endSnap = async (a, p, free) => {
    const q = end(a, p);
    if (free) return q;
    const g = await OBR.scene.grid.snapPosition(q, 1, true, false);
    const s = a.seg;
    return distToSeg(g.x, g.y, s.ax, s.ay, s.bx, s.by) < 1 && Math.hypot(g.x - q.x, g.y - q.y) < S().dpi * 0.35 ? { x: g.x, y: g.y } : q;
  };
  const noWall = () => OBR.notification.show(NO_WALL, "WARNING");
  return {
    ...gmMode(MODE_DOOR, "door-add.svg", "Criar porta: clique no início e no fim do vão sobre uma borda da névoa do Owlbear (ou arraste) · Alt = sem grade · Shift + clique = apagar porta"),
    cursors: [{ cursor: "crosshair" }],
    preventDrag: { dragging: false },
    async onToolClick(_, ev) {
      // Shift: apaga a porta sob o cursor (fica vermelha ao passar o mouse)
      if (ev.shiftKey && (!draft || !draft.a)) {
        const g = doorAt(ev.pointerPosition);
        A.setDoom(null);
        if (!g) return OBR.notification.show("Shift + clique numa porta para apagá-la.", "INFO");
        if (S().selDoor === g.id) A.selectDoor(null);
        await editDoors((ds) => { delete ds[g.id]; });
        return OBR.notification.show("Porta apagada.");
      }
      if (!draft || draft.mode !== MODE_DOOR) {
        const p = await snapDoor(ev.pointerPosition, ev.altKey);
        if (!p) return noWall();
        draft = { mode: MODE_DOOR, a: p }; preview([p, p], DOOR_COLOR); return;
      }
      const a = draft.a;
      draft = null;
      clearPreview();
      await createDoor(a, await endSnap(a, ev.pointerPosition, ev.altKey));
    },
    async onToolMove(_, ev) {
      if (ev.shiftKey && !draft?.a) {   // Shift: modo apagar — destaca a porta sob o cursor
        const g = doorAt(ev.pointerPosition);
        A.setDoom(g ? g.id : null);
        return mark(null);
      }
      A.setDoom(null);
      if (draft?.mode === MODE_DOOR && draft.a) {
        const q = end(draft.a, ev.pointerPosition);
        preview([draft.a, q], DOOR_COLOR);
        return mark(q);
      }
      mark(await snapDoor(ev.pointerPosition, ev.altKey));   // sem parede perto: marcador some
    },
    onActivate() { A.setShowEdges(true); },
    async onToolDragStart(_, ev) {
      const mine = { mode: MODE_DOOR, a: null, drag: true };
      draft = mine;
      const a = await snapDoor(ev.pointerPosition, ev.altKey);
      if (draft !== mine) return;
      if (!a) { draft = null; return noWall(); }
      mine.a = a;
    },
    onToolDragMove(_, ev) {
      if (!draft?.drag || !draft.a) return;
      preview([draft.a, end(draft.a, ev.pointerPosition)], DOOR_COLOR);
    },
    async onToolDragEnd(_, ev) {
      if (!draft?.drag) return;
      const mine = draft;
      draft = null;
      clearPreview();
      if (mine.a) await createDoor(mine.a, await endSnap(mine.a, ev.pointerPosition, ev.altKey));
    },
    onKeyDown(_, ev) { if (ev.key === "Escape" && draft?.mode === MODE_DOOR) { draft = null; clearPreview(); } },
    onKeyUp(_, ev) { if (ev.key === "Shift") A.setDoom(null); },
    onDeactivate() { A.setShowEdges(false); A.setDoom(null); mark(null); if (draft?.mode === MODE_DOOR) { draft = null; clearPreview(); } },
  };
}

// ---------------------------------------------------------------- registro
export async function setupTools(getState, actions) {
  S = getState;
  A = actions;
  await OBR.tool.create({
    id: TOOL_ID,
    icons: [{ icon: icon("icon.svg"), label: "Névoa & Portas (portas)" }],
    defaultMode: MODE_USE,
  });
  // Cada modo é registrado isolado: se um falhar, os outros continuam.
  const mk = async (m) => { try { await OBR.tool.createMode(m); } catch (e) { console.error("[Névoa] modo", m.id, e); } };
  await mk(useMode());
  await mk(doorMode());
  await mk(pointerHandMode());
  await mk(linkMode());
  await mk(pickMode());
  // Botão 👁 na barra da Névoa (mestre): ver só o que os jogadores enxergam (as luzes deles; o resto fica escondido).
  try {
    await OBR.tool.createAction({
      id: ACTION_PREVIEW,
      icons: [{ icon: icon("eye.svg"), label: "Névoa & Portas: ver como os jogadores (liga/desliga)", filter: { activeTools: [FOG_TOOL], roles: ["GM"] } }],
      onClick() {
        const on = S().gmView !== PARTY;
        A.setView(on ? PARTY : null);
        OBR.notification.show(on ? "Vendo como os jogadores: só aparece o que as luzes e a visão deles revelam."
          : "Visão do mestre: todas as luzes.");
      },
    });
  } catch (e) { console.error("[Névoa] prévia", e); }
  // Ao escolher a ferramenta Apontar do Owlbear, já entra no modo mão (desligável em Cena).
  // O Owlbear liga o modo padrão dele logo depois de trocar de ferramenta, então tenta de novo em seguida.
  try {
    OBR.tool.onToolChange((t) => {
      if (t !== POINTER_TOOL || !S().settings.pointerHand) return;
      const go = () => OBR.tool.activateMode(POINTER_TOOL, MODE_HAND).catch(() => {});
      go();
      setTimeout(go, 60);
      setTimeout(async () => {
        try { if ((await OBR.tool.getActiveTool()) === POINTER_TOOL && (await OBR.tool.getActiveToolMode()) !== MODE_HAND) go(); } catch {}
      }, 300);
    });
  } catch (e) { console.error("[Névoa] apontar", e); }
}

export async function setupMenus() {
  // Botão direito num interruptor/botão: acionar (todos; jogador precisa estar perto)
  await OBR.contextMenu.create({
    id: `${ID}/press`,
    icons: [{ icon: icon("switch-on.svg"), label: "Acionar (ligar/desligar)",
      filter: { max: 1, every: [{ key: ["metadata", CTRL_KEY], operator: "!=", value: undefined }] } }],
    onClick(ctx) { const it = ctx.items[0]; if (it) useCtrl(it); },
  });
  // Editor completo dentro do menu do botão direito (mestre).
  await OBR.contextMenu.create({
    id: `${ID}/menu`,
    icons: [{ icon: icon("icon.svg"), label: "Névoa & Portas", filter: { roles: ["GM"] } }],
    embed: { url: new URL("menu.html?v=295", import.meta.url).href, height: 420 },
  });
}
