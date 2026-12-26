const $ = (q) => document.querySelector(q),
  canvas = $("#hero");
let red = 0,
  move = "",
  start = 0,
  level = 0,
  analyser = null,
  playing = false;
function act(m) {
  move = m;
  start = performance.now();
}
const bounds = $("#bounds");
function mobileLayout() {
  const vv = window.visualViewport;
  const h = vv && vv.scale === 1 ? vv.height : innerHeight;
  const top = vv && vv.scale === 1 ? vv.offsetTop : 0;
  document.body.style.setProperty("--view-height", h + "px");
  document.body.style.setProperty("--view-top", top + "px");
  const keyboard =
    document.activeElement === $("form input") &&
    (h < innerHeight - 90 || h < 510);
  document.body.classList.toggle("typing", keyboard);
  document.body.classList.toggle("tiny", keyboard && h < 220);
}
function measureStage() {
  const b = bounds.getBoundingClientRect();
  window.stageBox = b.width
    ? {
        x: b.left + b.width / 2,
        y: b.top + b.height / 2,
        height: Math.max(0, Math.min(b.height, b.width * 1.2)),
      }
    : null;
  window.dispatchEvent(new Event("stagechange"));
}
mobileLayout();
measureStage();
if (window.ResizeObserver) new ResizeObserver(measureStage).observe(bounds);
for (const name of ["resize", "scroll"])
  window.visualViewport?.addEventListener(name, () => {
    mobileLayout();
    measureStage();
  });
window.addEventListener("resize", () => {
  mobileLayout();
  measureStage();
});
for (const name of ["focusin", "focusout"])
  document.addEventListener(name, () => requestAnimationFrame(mobileLayout));
if (!document.fullscreenEnabled) $("#screenBtn").disabled = true;
function arena() {
  const view = createArena(canvas),
    samples = new Uint8Array(256);
  let aimX = 0,
    aimY = 0,
    x = 0,
    y = 0,
    angle = 0,
    zoom = 1,
    drag = null,
    last = -50;
  function resize() {
    let w = innerWidth,
      h = innerHeight,
      mobile = matchMedia("(max-width:900px),(max-aspect-ratio:11/10)").matches,
      short = h <= 520 && w > 500;
    let scale = Math.min(1.7, devicePixelRatio, Math.sqrt(2100000 / w / h));
    const box = window.stageBox;
    if (box) {
      view.resize(
        Math.round(w * scale),
        Math.round(h * scale),
        Math.max(0.01, (box.height / h) * 1.07 * zoom),
        0.5 - box.x / w,
        0.5 - box.y / h,
      );
      return;
    }
    view.resize(
      Math.round(w * scale),
      Math.round(h * scale),
      zoom *
        (short
          ? 0.7
          : mobile
            ? Math.min(0.6, (w / h) * 1.45)
            : h < 790
              ? 0.734
              : 0.8),
      short ? 0.14 : mobile ? 0 : 0.036,
      short ? 0.04 : mobile ? -0.015 : 0.1,
    );
  }
  addEventListener("stagechange", resize);
  resize();
  function render(now) {
    requestAnimationFrame(render);
    if (
      document.body.classList.contains("film") ||
      now - last < 31 ||
      document.hidden
    )
      return;
    last = now;
    let d = (now - start) / 1000;
    let round = 0,
      shape = null;
    if (playing && window.readSpeech) {
      const sample = window.readSpeech();
      level = sample[0];
      round = sample[1];
      shape = sample[2];
    } else if (playing && analyser) {
      analyser.getByteTimeDomainData(samples);
      level =
        0.46 * level +
        0.54 *
          Math.min(
            1,
            Math.sqrt(samples.reduce((a, b) => a + (b - 128) ** 2, 0) / 256) /
              13,
          );
    } else level = 0;
    x += (aimX - x) * 0.19;
    y += (aimY - y) * 0.19;
    view.draw(
      red,
      move === "标准姿势" ? 20 : d < 3 ? actionNames.indexOf(move) : -1,
      move === "标准姿势" ? 0 : d % 3,
      angle,
      level,
      move === "标准姿势" ? 0 : x,
      move === "标准姿势" ? 0 : y,
      round,
      playing,
      shape,
      now / 1000,
    );
  }
  requestAnimationFrame(render);
  const fingers = new Map();
  const distance = () => {
    const [a, b] = fingers.values();
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };
  let pinch;
  canvas.onpointerdown = (e) => {
    if (document.body.classList.contains("film")) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) {
      canvas.setPointerCapture(e.pointerId);
      pinch = zoom / distance();
      canvas.dataset.drag = "1";
      drag = null;
      return;
    }
    drag = { origin: e.clientX, top: e.clientY, angle };
    canvas.setPointerCapture(e.pointerId);
    canvas.dataset.drag = "";
  };
  canvas.onpointermove = (e) => {
    if (fingers.has(e.pointerId))
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size > 1) {
      zoom = Math.min(1.29, Math.max(0.71, pinch * distance()));
      resize();
      return;
    }
    if (drag) {
      if (Math.hypot(e.clientX - drag.origin, e.clientY - drag.top) > 5)
        canvas.dataset.drag = "1";
      angle = drag.angle + (e.clientX - drag.origin) * 0.012;
    } else {
      aimX = (e.clientX / innerWidth) * 2 - 1;
      aimY = 1 - (e.clientY / innerHeight) * 2;
    }
  };
  canvas.onpointercancel =
    canvas.onpointerup =
    canvas.onpointerleave =
      (e) => {
        fingers.delete(e.pointerId);
        drag = null;
        aimX = aimY = 0;
      };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom = Math.min(1.29, Math.max(0.71, zoom - e.deltaY * 0.00072));
    resize();
  };
  canvas.ondblclick = $("#reset").onclick = () => {
    zoom = 1;
    angle = 0;
    if (move === "标准姿势") act("聊天");
    resize();
  };
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    notice("正在恢复 3D 场景");
  });
}
// Older in-app browsers lack HTMLDialogElement.
for (const el of document.querySelectorAll("dialog")) {
  if (!el.showModal) {
    el.showModal = () => el.setAttribute("open", "");
    el.close = () => {
      el.removeAttribute("open");
      el.dispatchEvent(new Event("close"));
    };
  }
}
$("#actions").onclick = () => $("#motions").showModal();
for (const name of actionNames) {
  const btn = document.createElement("button");
  btn.textContent = name;
  btn.onclick = () => {
    $("#motions").close();
    act(name);
  };
  $("#grid").append(btn);
}
const standard = document.createElement("button");
standard.style.gridColumn = "1/-1";
standard.textContent = "标准姿势 · 拖动查看三视图";
standard.onclick = () => {
  $("#motions").close();
  $("#reset").click();
  act("标准姿势");
};
$("#grid").append(standard);
$("#motions .close").onclick = () => $("#motions").close();
let initialized = false;
function ensureArena() {
  if (initialized) return;
  initialized = true;
  try {
    arena();
  } catch (e) {
    document.body.classList.add("basic");
    document
      .querySelector(".player")
      .insertAdjacentHTML(
        "beforeend",
        '<canvas id="basic" width="700" height="864"></canvas>',
      );
    let script = document.createElement("script");
    script.src = "avatar.js";
    document.body.append(script);
    $("#basic").onclick = () => canvas.click();
  }
}
