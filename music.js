(() => {
  const el = (id) => document.getElementById(id);
  const audio = el("sea"),
    panel = el("musicPanel"),
    button = el("musicBtn"),
    power = el("musicPower"),
    slider = el("musicLevel"),
    demo = el("toneDemo");
  let enabled = true,
    level = 20,
    ctx,
    gain,
    state = "waiting",
    attempt = 0;
  try {
    const pref = JSON.parse(localStorage.getItem("cfl-music"));
    if (typeof pref?.enabled === "boolean") enabled = pref.enabled;
    if (Number.isInteger(pref?.level) && pref.level >= 0 && pref.level <= 100)
      level = pref.level;
  } catch {}
  function save() {
    try {
      localStorage.setItem("cfl-music", JSON.stringify({ enabled, level }));
    } catch {}
  }
  function reduced() {
    return (
      el("mic").matches(".armed, .on") ||
      (!el("pause").hidden && el("pause").textContent !== "继续") ||
      !demo.paused
    );
  }
  function volume() {
    const talking = reduced();
    const value = (level / 100) * (talking ? 0.16 : 1);
    if (gain) {
      gain.gain.setTargetAtTime(value, ctx.currentTime, talking ? 0.045 : 0.18);
    } else audio.volume = value;
    render();
  }
  function render() {
    slider.value = level;
    slider.setAttribute("aria-valuetext", level + "%");
    el("musicValue").textContent = level + "%";
    power.setAttribute("aria-checked", String(enabled));
    button.dataset.state = enabled ? state : "off";
    el("musicHint").textContent = !enabled
      ? "背景音乐已关闭"
      : state === "error"
        ? "加载失败，点按页面重试"
        : state !== "playing"
          ? "点按页面后开始播放"
          : !level
            ? "当前音量为零"
            : el("mic").classList.contains("armed")
              ? "麦克风已开启 · 音乐已自动调低"
              : "单曲循环 · 对话时自动降低音量";
  }
  function start() {
    if (
      !enabled ||
      document.hidden ||
      (!audio.paused && (!ctx || ctx.state === "running"))
    )
      return;
    const id = ++attempt;
    try {
      if (audio.error) audio.load();
      if (!ctx) {
        // iOS ignores HTMLMediaElement.volume. Keep a separate gain path
        // so pausing TTS never pauses the music or drives mouth animation.
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (Audio) {
          ctx = new Audio();
          gain = ctx.createGain();
          gain.gain.value = (level / 100) * (reduced() ? 0.16 : 1);
          ctx.createMediaElementSource(audio).connect(gain);
          gain.connect(ctx.destination);
          ctx.onstatechange = () => {
            if (enabled && ctx.state === "running" && !audio.paused) {
              state = "playing";
              render();
            }
          };
        }
      }
      volume();
      ctx?.resume().catch(() => {});
      audio.play()?.catch((e) => {
        if (id !== attempt || !enabled) return;
        state = e.name === "NotSupportedError" ? "error" : "waiting";
        render();
      });
    } catch {
      state = "error";
      render();
    }
  }
  function pause() {
    ++attempt;
    audio.pause();
    state = "waiting";
    render();
  }
  audio.onplaying = () => {
    state = ctx && ctx.state !== "running" ? "waiting" : "playing";
    render();
  };
  audio.onerror = () => {
    state = "error";
    render();
  };
  button.onclick = () => panel.showModal();
  el("musicClose").onclick = () => panel.close();
  power.onclick = () => {
    enabled = !enabled;
    save();
    render();
    if (enabled) start();
    else pause();
  };
  slider.oninput = () => {
    level = Number(slider.value);
    volume();
    save();
    render();
    start();
  };
  for (const type of ["click", "touchend", "keydown", "WeixinJSBridgeReady"])
    document.addEventListener(type, start, { passive: true });
  const observer = new MutationObserver(volume);
  observer.observe(el("mic"), { attributes: true, attributeFilter: ["class"] });
  observer.observe(el("pause"), { attributes: true, childList: true });
  for (const event of ["play", "pause", "ended"])
    demo.addEventListener(event, volume);
  document.addEventListener("visibilitychange", () =>
    document.hidden ? pause() : start(),
  );
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", start);
  render();
  start();
})();
