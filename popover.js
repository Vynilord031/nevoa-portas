import {
  OBR, WALL_KEY, SRC_KEY, SETTINGS_KEY, isFogWall, getScale, DEFAULT_SCALE, reachUnits, toPx, toUnits, fmtUnits,
  normSettings, normSrc, normDoor, isMine, doorEndsOf, reachDistance, requestDoor, VIEW_KEY, DOORS_KEY,
  GROUPS_KEY, CTRL_KINDS, normGroup, toggleGroup, editGroups, createCtrl, PARTY,
  TOOL_ID, MODE_DOOR, MODE_LINK, FOG_TOOL, SEL_DOOR, walkUnits, EXPLORE_MSG, EXPLORE_SKIP, ID,
} from "./shared.js?v=301";
import { mountEditor, variantGrid } from "./editor.js?v=301";

const $ = (id) => document.getElementById(id);
const isSrc = (i) => i.metadata[SRC_KEY] !== undefined;
const isWall = isFogWall;                                  // formas da névoa do Owlbear
const isOldWall = (i) => i.metadata[WALL_KEY] !== undefined;   // paredes da versão antiga (desenhos escondidos)
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let myId = "";
let dpi = 150;
let settings = normSettings();
let scale = DEFAULT_SCALE;

function applyTheme(t) {
  const r = document.documentElement.style;
  if (t?.background?.paper) r.setProperty("--bg", t.background.paper);
  if (t?.text) { r.setProperty("--fg", t.text.primary); r.setProperty("--muted", t.text.secondary); }
  if (t?.primary) r.setProperty("--accent", t.primary.main);
}

// ------------------------------------------------------------ abas
let curTab = "home";
function showMain(name) {
  curTab = name;
  for (const x of document.querySelectorAll("[data-main]")) x.classList.toggle("on", x.dataset.main === name);
  for (const p of document.querySelectorAll("[data-mpane]")) p.classList.toggle("on", p.dataset.mpane === name);
}

// ------------------------------------------------------------ ver como (prévia do mestre, só neste computador)
const getView = () => { try { return localStorage.getItem(VIEW_KEY) || ""; } catch { return ""; } };
function setView(v) {
  try { if (v) localStorage.setItem(VIEW_KEY, v); else localStorage.removeItem(VIEW_KEY); } catch {}
  OBR.broadcast.sendMessage(VIEW_KEY, { v: v || null }, { destination: "LOCAL" }).catch(() => {});
  renderView();
}
let players = [];
function renderView() {
  const cur = getView();
  const box = $("viewAs");
  box.innerHTML = "";
  const opts = [["", "Mestre (vê tudo)"], [PARTY, "Jogadores (todos)"], ...players.filter((p) => p.role !== "GM").map((p) => [p.id, p.name])];
  if (cur && !opts.some(([id]) => id === cur)) opts.push([cur, "jogador (fora da sala)"]);
  for (const [id, name] of opts) {
    const o = document.createElement("option");
    o.value = id; o.textContent = name;
    box.appendChild(o);
  }
  box.value = cur;
  box.onchange = () => setView(box.value);
  const on = !!cur;
  $("qPreview").classList.toggle("on", on);
  $("qPreviewTxt").textContent = on ? "Voltar a ver tudo" : "Ver como jogadores";
  renderStatus();
}

// ------------------------------------------------------------ ferramentas (atalhos)
async function useTool(tool, mode, note) {
  try {
    await OBR.tool.activateTool(tool);
    if (mode) await OBR.tool.activateMode(tool, mode);
    if (note) OBR.notification.show(note, "INFO");
  } catch (e) { console.error("[Névoa] ferramenta", e); }
}

// ------------------------------------------------------------ cena (mestre)
let stats = { fog: false, walls: 0, lights: 0, doors: 0, owned: 0 };
let stepsTouched = false;   // o mestre abriu/fechou o passo a passo: não mexe mais sozinho

function renderStatus() {
  const view = getView();
  const chips = [
    [stats.fog ? "🌑 Mapa escuro" : "☀️ Mapa claro", stats.fog ? "ok" : "", "scene"],
    [`🧱 ${stats.walls}`, "", "", "Formas de névoa (paredes)"],
    [`💡 ${stats.lights}`, "", "", "Luzes"],
    [`🚪 ${stats.doors}`, "", "", "Portas"],
  ];
  if (view) chips.push(["👁️ Vendo como jogador ✕", "warn", "unview", "Clique para voltar a ver tudo"]);
  const box = $("status");
  box.innerHTML = chips.map(([t, cls, go, title]) => `<span class="chip ${cls}${go ? " link" : ""}" ${go ? `data-go="${go}"` : ""} ${title ? `title="${esc(title)}"` : ""}>${esc(t)}</span>`).join("");
  for (const c of box.querySelectorAll("[data-go]")) c.onclick = () => (c.dataset.go === "unview" ? setView("") : showMain(c.dataset.go));
}

function renderSteps() {
  const steps = [
    { done: stats.fog, t: "Escurecer o mapa", d: "Deixa a cena no escuro. Só as luzes iluminam.", b: stats.fog ? "" : "Escurecer", go: () => setFog(true) },
    { done: stats.walls > 0, t: "Desenhar as paredes", d: "Na ferramenta Névoa do Owlbear, desenhe as salas. As bordas viram paredes.", b: "Abrir Névoa", go: () => useTool(FOG_TOOL, null, "Desenhe as formas das salas: as bordas viram paredes.") },
    { done: stats.lights > 0, t: "Dar luz aos personagens", d: "Clique num token no mapa e escolha 🔥 Tocha, 🔦 Lanterna ou 👁️ Visão no escuro.", b: "", go: null },
    { done: stats.doors > 0, t: "Colocar portas", d: "Clique no início e no fim do vão, sobre a borda de uma parede.", b: "Criar porta", go: createDoor },
    { done: false, t: "Testar", d: "Veja a cena como os jogadores veem.", b: getView() ? "Voltar a ver tudo" : "Ver como jogadores", go: () => setView(getView() ? "" : PARTY) },
  ];
  const n = steps.slice(0, 4).filter((s) => s.done).length;
  $("stepsCount").textContent = n === 4 ? "✔ pronto" : `${n}/4`;
  if (!stepsTouched) $("stepsBox").open = n < 4;
  const ol = $("steps");
  ol.innerHTML = steps.map((s, i) => `<li class="${s.done ? "done" : ""}">
      <span class="ck">${s.done ? "✔" : i + 1}</span>
      <div><b>${esc(s.t)}</b><small>${esc(s.d)}</small></div>
      ${s.b ? `<button class="act${s.done ? "" : " primary"}" data-step="${i}">${esc(s.b)}</button>` : ""}</li>`).join("");
  for (const b of ol.querySelectorAll("[data-step]")) b.onclick = () => steps[+b.dataset.step].go?.();
}

// 3.0: "Escurecer" é o escuro da própria extensão (settings.dark). No motor clássico também liga o
// "preencher com névoa" do Owlbear.
const classic = () => settings.engine === "classic";
async function setFog(on) {
  try {
    const cur = normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
    settings = { ...cur, dark: on };
    await OBR.scene.setMetadata({ [SETTINGS_KEY]: settings });
    if (classic()) await OBR.scene.fog.setFilled(on);
  } catch (e) { console.error("[Névoa] névoa", e); }
  stats.fog = on; $("fogFill").checked = on;
  renderStatus(); renderSteps();
}
const createDoor = () => useTool(TOOL_ID, MODE_DOOR, "Criar porta: clique no início e no fim do vão, sobre a borda da névoa (ou arraste). Shift+clique apaga.");

async function refreshScene() {
  const md = await OBR.scene.getMetadata();
  settings = normSettings(md[SETTINGS_KEY]);
  $("scaleInfo").textContent = `Escala: 1 célula = ${fmtUnits(scale.multiplier, scale)} (configurada no Owlbear). As distâncias da extensão usam essa unidade.`;
  $("reachLabel").textContent = `Alcance para abrir portas (${scale.unit})`;
  $("walkLabel").textContent = `Velocidade de caminhada (${scale.unit || "un."}/s)`;
  for (const el of document.querySelectorAll("[data-set]")) {
    if (el === document.activeElement) continue;
    const k = el.dataset.set;
    const v = k === "reachU" ? reachUnits(settings, scale) : k === "walkSpeed" ? walkUnits(settings, scale) : settings[k];
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
  }
  const turn = ((settings.coneTurn || 0) % 360 + 360) % 360;
  $("coneTurn").textContent = `${turn ? `${turn}°` : "padrão"} · girar 90°`;
  if (classic()) { try { stats.fog = !!(await OBR.scene.fog.getFilled()); } catch {} }
  else stats.fog = !!settings.dark;
  $("fogFill").checked = stats.fog;
  $("classicEngine").checked = classic();
  const all = await OBR.scene.items.getItems((i) => isWall(i) || isSrc(i) || isOldWall(i));
  const n = (f) => all.filter(f).length;
  stats.walls = n(isWall);
  stats.lights = n(isSrc);
  stats.owned = all.filter((i) => isSrc(i) && normSrc(i.metadata[SRC_KEY]).owners.length).length;
  stats.doors = Object.keys(md[DOORS_KEY] || {}).length;
  $("counts").textContent = `${stats.walls} forma(s) de névoa · ${stats.doors} porta(s) · ${stats.lights} luz(es), ${stats.owned} com jogador.`;
  const old = all.filter(isOldWall);
  $("oldWalls").classList.toggle("hide", !old.length);
  $("oldWalls").textContent = `Apagar ${old.length} parede(s) antiga(s) da extensão`;
  $("oldWalls").onclick = async () => { await OBR.scene.items.deleteItems(old.map((i) => i.id)); refreshScene(); };
  renderStatus();
  renderSteps();
  renderGroups(md[GROUPS_KEY] || {});
}

// Interruptores e botões: lista dos grupos com liga/desliga.
function renderGroups(groups) {
  const list = Object.entries(groups);
  $("groupsBox").classList.toggle("hide", !list.length);
  const box = $("groupList");
  box.innerHTML = "";
  for (const [gid, raw] of list) {
    const g = normGroup(raw);
    const row = document.createElement("div");
    row.className = "row" + (g.on ? " on" : "");
    const info = document.createElement("div");
    info.innerHTML = `${g.kind === "button" ? "🔘" : "🔌"} <b>${esc(g.name || "(sem nome)")}</b> <small class="muted">${g.kind === "button" ? (g.on ? "portas abertas" : "portas fechadas") : (g.on ? "aceso" : "apagado")}</small>`;
    const b = document.createElement("button");
    b.className = "act" + (g.on ? "" : " primary");
    b.textContent = g.kind === "button" ? (g.on ? "Fechar" : "Abrir") : (g.on ? "Apagar" : "Acender");
    b.onclick = async () => { b.disabled = true; await toggleGroup(gid); };
    const del = document.createElement("button");
    del.className = "act ghost";
    del.textContent = "✕";
    del.title = "Apagar grupo (as lâmpadas e portas dele ficam livres)";
    del.onclick = () => editGroups((gs) => { delete gs[gid]; });
    row.append(info, b, del);
    box.appendChild(row);
  }
}

// Criar interruptor/botão: primeiro a grade de aparências; o clique numa delas cria o objeto.
function pickCtrl(kind) {
  const box = $("ctrlPicker");
  if (!box.classList.contains("hide") && box.dataset.kind === kind) { box.classList.add("hide"); return; }
  box.dataset.kind = kind;
  box.innerHTML = `<h4>Escolha a aparência do ${kind === "button" ? "botão" : "interruptor"}</h4>${variantGrid(kind, "")}
    <p class="muted">Ele aparece no centro da tela, já com um grupo novo. Depois use 🔗 Ligar.</p>`;
  box.classList.remove("hide");
  for (const b of box.querySelectorAll(".vopt")) b.onclick = async () => {
    box.classList.add("hide");
    try {
      await createCtrl(kind, b.dataset.variant);
      OBR.notification.show(`${CTRL_KINDS[kind]} criado no centro da tela. Agora clique em 🔗 Ligar e depois nas ${kind === "button" ? "portas" : "lâmpadas"}.`);
    } catch (e) { console.error("[Névoa] criar controle", e); OBR.notification.show("Não consegui criar o objeto.", "ERROR"); }
  };
}

// Modo Exploração: primeiro o aviso (a menos que a pessoa tenha pedido para não mostrar mais)
async function openExplore() {
  let skip = false;
  try { skip = localStorage.getItem(EXPLORE_SKIP) === "1"; } catch {}
  if (skip) return OBR.broadcast.sendMessage(EXPLORE_MSG, { t: "go" }, { destination: "LOCAL" }).catch(() => {});
  return OBR.modal.open({ id: `${ID}/explore-intro`, url: new URL("explore-intro.html?v=301", import.meta.url).href, width: 460, height: 500 }).catch(() => {});
}

let setTimer = null, setPatch = {};
function bindSettings() {
  for (const el of document.querySelectorAll("[data-set]")) {
    const write = (clamp) => {
      const k = el.dataset.set;
      let v;
      if (el.type === "checkbox") v = el.checked;
      else if (el.type === "number" || el.type === "range") {
        v = Number(el.value);
        if (el.value === "" || !Number.isFinite(v)) return;
        const min = Number(el.min), max = Number(el.max);
        if (v < min || v > max) { if (!clamp) return; v = Math.min(max, Math.max(min, v)); el.value = v; }
      } else v = el.value;
      settings = { ...settings, [k]: v };
      setPatch[k] = v;
      clearTimeout(setTimer);
      setTimer = setTimeout(async () => {
        const p = setPatch; setPatch = {};
        const cur = normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
        await OBR.scene.setMetadata({ [SETTINGS_KEY]: { ...cur, ...p } });
      }, 80);
    };
    el.addEventListener("input", () => write(false));
    el.addEventListener("change", () => write(true));
  }
  // Se a lanterna apontar para o lado errado no seu Owlbear, gire o cone de 90 em 90 graus.
  $("coneTurn").onclick = async () => {
    const cur = normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
    await OBR.scene.setMetadata({ [SETTINGS_KEY]: { ...cur, coneTurn: (((cur.coneTurn || 0) + 90) % 360) } });
  };
  $("fogFill").onchange = () => setFog($("fogFill").checked);
  OBR.scene.fog.onChange?.((f) => { if (!classic()) return; stats.fog = !!f.filled; $("fogFill").checked = stats.fog; renderStatus(); renderSteps(); });
  // motor clássico: volta às luzes/paredes nativas do Owlbear (a extensão mostra de novo as formas da névoa)
  $("classicEngine").onchange = async () => {
    const cur = normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
    settings = { ...cur, engine: $("classicEngine").checked ? "classic" : "own" };
    await OBR.scene.setMetadata({ [SETTINGS_KEY]: settings });
  };
  // atalhos
  $("qDoor").onclick = createDoor;
  $("qPreview").onclick = () => setView(getView() ? "" : PARTY);
  $("qSwitch").onclick = () => pickCtrl("switch");
  $("qButton").onclick = () => pickCtrl("button");
  $("qLink").onclick = () => useTool(TOOL_ID, MODE_LINK, "Ligar: clique no interruptor/botão e depois em cada lâmpada ou porta (clique de novo para tirar).");
  $("qExplore").onclick = openExplore;
  $("qFog").onclick = () => useTool(FOG_TOOL, null, "Desenhe as formas das salas: as bordas viram paredes.");
  $("stepsBox").querySelector("summary").addEventListener("click", () => { stepsTouched = true; });
}

// Seleção: ao clicar num item (ou Ctrl+clique numa porta), a aba Selecionado abre sozinha.
let selCount = 0, selDoor = null;
function onSelection(n, door) {
  const had = selCount > 0 || !!selDoor;
  selCount = n; selDoor = door;
  const has = n > 0 || !!door;
  const badge = $("selBadge");
  badge.classList.toggle("hide", !has);
  badge.textContent = door && !n ? "🚪" : String(n);
  if (has && !had && curTab === "home") showMain("obj");
}

// ------------------------------------------------------------ jogador
async function refreshPlayer() {
  const all = await OBR.scene.items.getItems((i) => isSrc(i) || i.layer === "CHARACTER" || i.layer === "MOUNT");
  const mine = all.filter((i) => isMine(i, myId));
  const box = $("mine");
  box.innerHTML = mine.length ? "" : '<p class="muted card">Nenhum personagem seu ainda. Mova o seu token uma vez (ele passa a contar como seu) ou peça ao mestre para marcá-lo.</p>';
  for (const it of mine) {
    const row = document.createElement("div");
    row.className = "row";
    const name = document.createElement("div");
    name.innerHTML = `🧍 <b>${esc(it.name || "Token")}</b>`;
    const b = document.createElement("button");
    b.className = "act";
    b.textContent = "Ir até";
    b.onclick = async () => { await OBR.player.select([it.id]); OBR.viewport.animateToBounds(await OBR.scene.items.getItemBounds([it.id])); };
    row.append(name, b);
    box.appendChild(row);
  }

  const near = $("nearDoors");
  near.innerHTML = "";
  const reach = reachUnits(settings, scale);
  const limit = reach > 0 ? toPx(reach, scale, dpi) : 6 * dpi;
  const md = await OBR.scene.getMetadata();
  const doorMap = md[DOORS_KEY] || {};
  const doors = Object.entries(doorMap).map(([id, raw]) => ({ id, c: normDoor(raw), ends: doorEndsOf(raw) })).filter((x) => x.ends)
    .map((x) => ({ ...x, dist: reachDistance(all, myId, x.ends) }))
    .filter((x) => x.dist <= limit).sort((a, b) => a.dist - b.dist).slice(0, 8);
  if (!doors.length) near.innerHTML = '<p class="muted">Nenhuma porta perto dos seus personagens.</p>';
  const groups = md[GROUPS_KEY] || {};
  doors.forEach(({ id, c, dist }, i) => {
    const row = document.createElement("div");
    const grp = c.group && groups[c.group] ? normGroup(groups[c.group]) : null;
    const open = grp ? grp.on : Math.abs(c.p) > 0.02;
    row.className = "row" + (open ? " on" : "");
    const info = document.createElement("div");
    info.innerHTML = `🚪 <b>Porta ${i + 1}</b> <small class="muted">${esc(fmtUnits(toUnits(dist, scale, dpi), scale))} · ${open ? "aberta" : "fechada"}</small>`;
    const b = document.createElement("button");
    b.className = "act" + (c.locked || grp ? "" : " primary");
    b.textContent = grp ? `🔘 ${grp.name || "botão"}` : c.locked ? "🔒 Trancada" : open ? "Fechar" : "Abrir";
    b.disabled = c.locked || !!grp;
    if (grp) b.title = "Esta porta só abre pelo botão.";
    b.onclick = async () => { b.disabled = true; await requestDoor(id, open ? 0 : 1); b.disabled = c.locked; };
    row.append(info, b);
    near.appendChild(row);
  });
}

// ------------------------------------------------------------
OBR.onReady(async () => {
  OBR.theme.getTheme().then(applyTheme);
  OBR.theme.onChange(applyTheme);
  const role = await OBR.player.getRole();
  myId = await OBR.player.getId();

  if (!(await OBR.scene.isReady())) { $("msg").textContent = "Abra uma cena para usar a extensão."; return; }
  dpi = await OBR.scene.grid.getDpi();
  scale = await getScale();
  OBR.scene.grid.onChange(async (g) => { dpi = g.dpi; scale = await getScale(); });

  if (role === "GM") {
    $("gm").classList.remove("hide");
    for (const b of document.querySelectorAll("[data-main]")) b.onclick = () => showMain(b.dataset.main);
    mountEditor($("ed"));
    bindSettings();
    players = await OBR.party.getPlayers();
    renderView();
    // botão 👁 da barra da Névoa mudou a prévia: atualiza
    OBR.broadcast.onMessage(VIEW_KEY, () => renderView());
    OBR.party.onChange((p) => { players = p; renderView(); });
    await refreshScene();
    OBR.scene.onMetadataChange(() => refreshScene());
    OBR.scene.items.onChange(() => refreshScene());
    // seleção (itens e porta)
    let door = null;
    try { door = localStorage.getItem(SEL_DOOR) || null; } catch {}
    onSelection(((await OBR.player.getSelection()) || []).length, door);
    OBR.player.onChange((p) => onSelection((p.selection || []).length, selDoor));
    OBR.broadcast.onMessage(SEL_DOOR, (e) => onSelection(selCount, e.data?.id || null));
  } else {
    $("player").classList.remove("hide");
    $("status").classList.add("hide");
    $("pExplore").onclick = openExplore;
    settings =normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
    await refreshPlayer();
    OBR.scene.items.onChange(() => refreshPlayer());
    OBR.scene.onMetadataChange((md) => { settings = normSettings(md[SETTINGS_KEY]); refreshPlayer(); });
  }
});
