import { Motion } from "./avatar/controller.js?v=mic2";
const query = new URLSearchParams(location.search);
const daily = query.get("edition") === "daily";
if (daily) {
  document.body.classList.add("daily");
  document.title = "CFL 日常版 · 小联联和小赛赛";
  $("#editions a").removeAttribute("aria-current");
  $("#editions a:last-child").setAttribute("aria-current", "page");
  $("#helloDaily").hidden = false;
  $("#helloDaily").onclick = () => canvas.click();
}
const motion = (window.motion = new Motion());
motion.daily = daily;
let turn = 0,
  paused = false;
window.notice = notice;
const people = ["小联联", "小赛赛"],
  reply = $("#reply"),
  input = $("input"),
  form = $("form"),
  dialog = $("dialog");
let logs = JSON.parse(localStorage.getItem("cfl-v2") || "[[],[]]"),
  ctx,
  voiceController,
  voiceToken = "",
  controller,
  version = 0,
  muted = false,
  busy = false,
  recording = false,
  waiting = 0,
  group = 0,
  timer;
const icon = (id, k, title) => {
  let b = $("#" + id);
  b.innerHTML = '<i data-lucide="' + k + '"></i>';
  b.title = title;
  b.setAttribute("aria-label", title);
  lucide.createIcons();
};
function notice(str) {
  clearTimeout(timer);
  $("output").hidden = false;
  $("output").textContent = str;
  timer = setTimeout(() => ($("output").hidden = true), 2800);
}
function save() {
  try {
    localStorage.setItem("cfl-v2", JSON.stringify(logs));
  } catch {}
}
const intro = [
  "我是小联联，一号守门员。放心，门还在。",
  "我是小赛赛，十号前锋。准备好了吗？赛赛冲！",
];
function buttons() {
  micState();
  $("#pause").hidden = !playing;
  $("#pause").textContent = paused ? "继续" : "暂停";
  icon("send", busy ? "square" : "send-horizontal", busy ? "停止回复" : "发送");
  icon(
    "repeat",
    waiting ? "circle-stop" : "volume-2",
    waiting ? "停止朗读" : "朗读回复",
  );
  icon(
    "sound",
    muted ? "volume-x" : "volume-2",
    muted ? "开启声音" : "关闭声音",
  );
}
function audio() {
  ctx ??= new AudioContext();
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  if (!analyser) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(ctx.destination);
  }
}
function silence(reset = true) {
  turn++;
  if (reset && !recording) motion.interrupt();
  if (paused) ctx.resume();
  paused = false;
  version++;
  voiceController?.abort();
  playing = false;
  window.readSpeech = undefined;
  waiting = 0;
  buttons();
}
function stop() {
  $("#toneDemo").pause();
  controller?.abort();
  controller = null;
  busy = false;
  silence();
}
const post = (path, data, signal) =>
  fetch("https://cfl.yiyo.work/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CFL": "1" },
    body: JSON.stringify(data),
    signal,
  }).then((r) => {
    if (!r.ok) throw Object.assign(Error(), { status: r.status });
    return r;
  });
let fast = true,
  clones = [true, true],
  aliAsr = true;
const styles = [0, 1].map(
  (i) => localStorage.getItem("cfl-voice-" + i) || "clone",
);
const systems = new Map();
const chosen = (i) =>
  systems.has(styles[i])
    ? styles[i]
    : styles[i] === "clone" && clones[i]
      ? "clone"
      : styles[i] === "original" || !fast
        ? "original"
        : styles[i] === "soft"
          ? "soft"
          : "quick";
fetch("https://cfl.yiyo.work/api/voices")
  .then((r) => r.json())
  .then((data) => {
    fast = !!data.fast;
    clones = data.clones || clones;
    aliAsr = !!data.aliAsr;
    for (const i of [0, 1])
      if (clones[i])
        $("#voice" + i).add(new Option("实时 · 阿里复刻", "clone"), 0);
    fetch("./avatar/voices.json?v=570")
      .then((r) => r.json())
      .then((rows) => voiceBank(rows, data.systems))
      .catch(() => notice("百炼音色目录加载失败"));
    $("#aliOption").hidden = !aliAsr;
    refreshChoices();
  })
  .catch(() => {
    fast = false;
    clones = [false, false];
    aliAsr = false;
    refreshChoices();
  });

// LiveTalking-style ordered sentence queue. Fetch ahead while the current
// unit is playing. Validate every paid segment on the server.
function speechQueue(q, style, role = red) {
  const stamp = version,
    ctrl = (voiceController = new AbortController());
  let started = false,
    failed = false,
    network = Promise.resolve(),
    until = 0;
  const current = () => stamp === version && !ctrl.signal.aborted;
  const scheduled = new Map();
  const read = () => {
    let active = null;
    for (const sample of scheduled.values()) {
      if (sample.at <= ctx.currentTime && ctx.currentTime < sample.end)
        active = sample;
    }
    return active ? active.read() : [0, 0, null];
  };
  ctrl.signal.addEventListener(
    "abort",
    () => {
      for (const [node, sample] of scheduled) {
        node.stop();
        node.disconnect();
        sample.done();
      }
      scheduled.clear();
    },
    { once: true },
  );
  function begin() {
    if (!current() || ctx.state !== "running" || !scheduled.size) return;
    ctx.removeEventListener("statechange", begin);
    if (playing) return;
    playing = true;
    window.readSpeech = read;
    if (started) motion.pause(false);
    else motion.start();
    started = true;
    buttons();
  }
  function push(raw, token) {
    const text = raw.trim().slice(0, 300);
    if (!text || !current()) return;
    if (!waiting) {
      motion.prepare(role, q, text);
      waiting = 1;
      buttons();
    }
    network = network
      .then(async () => {
        if (!current() || failed) return;
        let emitted = false;
        const request = new AbortController();
        const abort = () => request.abort();
        ctrl.signal.addEventListener("abort", abort, { once: true });
        const timer = setTimeout(abort, 15000);
        try {
          const data = await post(
            "voice",
            {
              text,
              red: !!role,
              style: systems.has(style) ? "clone" : style,
              speaker: systems.has(style) ? style : "",
              token,
            },
            request.signal,
          );
          if (style === "clone" || systems.has(style)) {
            const reader = data.body.getReader();
            let bytes = new Uint8Array(0),
              received = false;
            while (current()) {
              const { value, done } = await reader.read();
              if (value) {
                const all = new Uint8Array(bytes.length + value.length);
                all.set(bytes);
                all.set(value, bytes.length);
                bytes = all;
              }
              if (bytes.length >= 4800 || (done && bytes.length)) {
                const n = bytes.length & ~1;
                if (!n) throw Error();
                const samples = new Int16Array(bytes.buffer, 0, n / 2);
                const chunk = ctx.createBuffer(1, samples.length, 24000);
                const pcm = chunk.getChannelData(0);
                for (let j = 0; j < pcm.length; j++)
                  pcm[j] = samples[j] / 32768;
                enqueue(chunk, "", !received);
                emitted = received = true;
                bytes = bytes.slice(n);
              }
              if (done) {
                if (!received || bytes.length) throw Error();
                break;
              }
            }
          } else
            enqueue(
              await ctx.decodeAudioData(await data.arrayBuffer()),
              text,
              false,
            );
        } catch (err) {
          // Do not repeat partially played speech or bypass quota responses.
          if (
            !current() ||
            emitted ||
            (style !== "clone" && !systems.has(style)) ||
            [403, 429].includes(err.status)
          )
            throw err;
          const fallback = await post(
            "voice",
            {
              text,
              red: !!role,
              style: "quick",
              token,
            },
            ctrl.signal,
          );
          const buffer = await ctx.decodeAudioData(
            await fallback.arrayBuffer(),
          );
          if (current()) {
            notice("当前音色不可用，暂用备用音色");
            enqueue(buffer, text, false);
          }
        } finally {
          clearTimeout(timer);
          ctrl.signal.removeEventListener("abort", abort);
        }
      })
      .catch(() => {
        failed = true;
      });
  }
  function enqueue(buffer, text, prebuffer) {
    if (!current()) return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(analyser);
    let at = Infinity,
      done;
    const clock = {
      get currentTime() {
        return Math.max(0, ctx.currentTime - at);
      },
    };
    const sample = window.articulation(buffer, clock, text);
    const ended = new Promise((resolve) => {
      done = resolve;
    });
    at = Math.max(
      ctx.currentTime + (prebuffer && !scheduled.size ? 0.065 : 0),
      until,
    );
    until = at + buffer.duration;
    scheduled.set(node, { at, end: until, read: sample, ended, done });
    node.onended = () => {
      node.disconnect();
      scheduled.delete(node);
      done();
      if (current() && !scheduled.size && playing) {
        playing = false;
        window.readSpeech = undefined;
        motion.pause(true);
      }
    };
    node.start(at);
    if (ctx.state === "running") begin();
    else {
      if (scheduled.size === 1) {
        if (!paused) notice("轻触页面开启语音播放");
        ctx.addEventListener("statechange", begin, { signal: ctrl.signal });
      }
    }
  }
  async function finish() {
    await network;
    await Promise.all([...scheduled.values()].map((sample) => sample.ended));
    if (!current()) return;
    if (started) {
      motion.pause(false);
      motion.end();
    } else motion.idle("语音失败");
    playing = false;
    waiting = 0;
    window.readSpeech = undefined;
    buttons();
    if (failed) notice("语音暂时不可用，可在音色中切换后重播");
  }
  return { push, finish };
}
async function speak(text, q = "", style = chosen(red)) {
  if (muted || !text.trim()) {
    motion.prepare(red, q, text);
    motion.end();
    return;
  }
  silence(false);
  audio();
  const queue = speechQueue(q, style);
  queue.push(text, voiceToken);
  await queue.finish();
}

function voiceBank(rows, live) {
  const list = $("#toneList"),
    demo = $("#toneDemo"),
    hint = $("#toneHint"),
    search = $("#toneSearch");
  const entries = new Map(rows.map((v) => [v.model + ":" + v.id, v]));
  function options(select, filter) {
    const groups = new Map();
    for (const [id, v] of entries) {
      const group = v.model + " · " + v.group;
      if (![group, v.name, v.desc, id].join(" ").toLowerCase().includes(filter))
        continue;
      if (!groups.has(group)) {
        const opt = document.createElement("optgroup");
        opt.label = group;
        groups.set(group, opt);
        select.append(opt);
      }
      groups
        .get(group)
        .append(new Option(v.name + " · " + v.desc + " / " + v.model, id));
    }
  }
  if (live) {
    for (const [id, v] of entries) systems.set(id, v);
    for (const i of [0, 1]) options($("#voice" + i), "");
    refreshChoices();
  }
  list.onchange = () => {
    demo.pause();
    const v = entries.get(list.value);
    $("#applyTone").hidden = !live || !v;
    if (!v) {
      demo.removeAttribute("src");
      demo.hidden = true;
      hint.textContent = "没有匹配的音色";
      return;
    }
    demo.hidden = false;
    demo.src = v.url;
    hint.textContent =
      v.group +
      " · 官方样音" +
      (live ? "，应用后点上方试听合成角色台词。" : "，暂未开通对话。");
  };
  demo.onplay = () => silence();
  demo.onerror = () => {
    if (list.value) hint.textContent = "样音未加载，请换一个音色或重试";
  };
  search.oninput = () => {
    list.replaceChildren();
    options(list, search.value.trim().toLowerCase());
    $("#voiceCount").textContent =
      "　" + list.options.length + " / " + entries.size + " 项";
    list.onchange();
  };
  for (const i of [0, 1])
    $("#apply" + i).onclick = () => {
      const sel = $("#voice" + i);
      sel.value = list.value;
      sel.onchange();
      hint.textContent =
        "已应用于" + (i ? "小赛赛" : "小联联") + "，点击上方试听。";
    };
  $("#voiceBank").hidden = false;
  search.oninput();
}
const settings = $("#voiceSettings");
function refreshChoices() {
  for (const i of [0, 1]) {
    const selector = $("#voice" + i);
    for (const option of selector.options)
      option.disabled = !fast && ["quick", "soft"].includes(option.value);
    selector.value = chosen(i);
  }
}
$("#voiceBtn").onclick = () => {
  stop();
  finishMic(true);
  refreshChoices();
  settings.showModal();
};
$("#voiceClose").onclick = () => settings.close();
settings.onclose = () => {
  stop();
  if (motion.mode !== red) motion.reset(red);
  welcome();
};
for (const i of [0, 1]) {
  const selector = $("#voice" + i);
  selector.onchange = () => {
    stop();
    styles[i] = selector.value;
    try {
      localStorage.setItem("cfl-voice-" + i, selector.value);
    } catch {}
  };
  $("#preview" + i).onclick = async () => {
    stop();
    audio();
    const queue = speechQueue("你好", selector.value, i);
    const b = $("#preview" + i);
    b.textContent = "播放中";
    queue.push(intro[i], "");
    await queue.finish();
    b.textContent = "试听";
  };
}
function welcome() {
  delete reply.dataset.retry;
  const last = logs[red]
    .filter((m) => m.role === "assistant" && m.voiceToken)
    .slice(-1)[0];
  voiceToken = last?.voiceToken || "";
  reply.textContent = last?.content || intro[red];
}
function greet(text) {
  delete reply.dataset.retry;
  stop();
  finishMic(true);
  voiceToken = "";
  reply.textContent = text;
  act("挥手");
  speak(text, "你好");
}
function select(i) {
  stop();
  finishMic(true);
  red = i;
  document.body.dataset.role = String(i);
  motion.reset(i);
  updateMode();
  $("#reset").click();
  document.body.style.setProperty("--accent", i === 1 ? "#ec4036" : "#1269ff");
  document.querySelectorAll(".person").forEach((b, n) => {
    b.classList.toggle("active", n === i);
    b.setAttribute("aria-pressed", String(n === i));
  });
  $("#nameTag").textContent = people[red];
  micState();
  welcome();
  act("挥手");
}
reply.addEventListener("click", () => {
  if (reply.dataset.retry) ask(reply.dataset.retry, false, true);
});
async function ask(text, second = false, spoken = false) {
  delete reply.dataset.retry;
  text = text.trim();
  if (!text) return;
  stop();
  finishMic(true);
  audio();
  input.value = "";
  input.blur();
  const relay =
    !second && /你们俩|你们两个|轮流回答|分别介绍自己|接力回答/.test(text);
  if (relay || second) select(second ? 1 : 0);
  motion.hint = "";
  motion.think("llm.request.start");
  let ctrl = (controller = new AbortController()),
    list = logs[red],
    msg = { role: "user", content: text },
    answer = "";
  const stamp = turn,
    style = chosen(red);
  let queue;
  const deadline = setTimeout(() => {
    if (controller !== ctrl) return;
    stop();
    motion.idle("请求超时");
    reply.dataset.retry = text;
    reply.textContent = "回答超时，点这里重试。";
  }, 35000);
  busy = true;
  voiceToken = "";
  buttons();
  reply.textContent = spoken ? "你说：" + text + " · 正在思考…" : "正在思考…";
  try {
    const r = await post(
      "chat",
      {
        messages: [
          ...list.slice(-12).map(({ role, content }) => ({ role, content })),
          msg,
        ],
        red: !!red,
      },
      ctrl.signal,
    );
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let lines = (pending + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      pending = lines.pop();
      for (let l of lines) {
        if (ctrl.signal.aborted) return;
        const event = JSON.parse(l);
        if (event.error) throw Error();
        if (
          event.motion &&
          typeof actionNames !== "undefined" &&
          actionNames.includes(event.motion)
        ) {
          act(event.motion);
          motion.hint = event.motion;
        }
        if (event.text) {
          answer = (answer + event.text).trimStart();
          reply.textContent = answer;
          reply.scrollTop = reply.scrollHeight;
        }
        if (
          event.speech &&
          event.segmentToken &&
          !muted &&
          stamp === turn &&
          style !== "original"
        ) {
          queue ??= speechQueue(text, style);
          queue.push(event.speech, event.segmentToken);
        }
        if (event.voiceToken) voiceToken = event.voiceToken;
      }
    }
    if (ctrl.signal.aborted) return;
    clearTimeout(deadline);
    if (!answer) throw Error();
    list.push(msg, { role: "assistant", content: answer, voiceToken });
    logs[red] = list.slice(-100);
    save();
    busy = false;
    buttons();
    if (stamp !== turn) return;
    if (queue) await queue.finish();
    else {
      const whole = speak(answer, text, style);
      const id = turn;
      await whole;
      if (relay && id === turn && !ctrl.signal.aborted) ask(text, true, spoken);
      return;
    }
    if (relay && stamp === turn && !ctrl.signal.aborted)
      ask(text, true, spoken);
  } catch (e) {
    if (!ctrl.signal.aborted) {
      silence();
      motion.idle("请求失败");
      reply.textContent = "暂时没连上，请再试一次。";
      if (spoken) {
        reply.textContent = "没能收到回答，点这里重试。";
        reply.dataset.retry = text;
      } else input.value = text;
      micState();
    }
  } finally {
    clearTimeout(deadline);
    if (controller === ctrl) {
      busy = false;
      buttons();
    }
  }
}
form.onsubmit = (e) => {
  e.preventDefault();
  if (busy) {
    stop();
    welcome();
  } else if (input.value.trim()) ask(input.value);
  else if (recording) finishMic();
  else {
    input.focus();
    notice("请输入消息，或点击麦克风说话");
  }
};
$("#sound").onclick = () => {
  muted = !muted;
  silence();
  if (!muted && !busy && !recording) speak(reply.textContent);
};
$("#repeat").onclick = () => {
  if (waiting) silence();
  else if (!busy && !recording && motion.reason !== "user.speech.end") {
    muted = false;
    speak(reply.textContent);
  }
};
document
  .querySelectorAll(".person")
  .forEach((b, i) => b.addEventListener("click", () => select(i)));
canvas.onclick = (e) => {
  if (e.detail && canvas.dataset.drag) return;
  greet("你好呀！我是" + people[red] + "。很高兴见到你！");
};
canvas.onkeydown = (e) => {
  if (e.key === "Enter") canvas.click();
};
$("#screenBtn").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notice("当前浏览器不支持全屏");
  }
};
document.onfullscreenchange = () =>
  icon(
    "screenBtn",
    document.fullscreenElement ? "minimize" : "maximize",
    document.fullscreenElement ? "退出全屏" : "全屏",
  );
const prompts = [
  ["1f44b", "打个招呼", "向我挥挥手，介绍一下你自己吧"],
  ["26bd", "聊聊足球", "教我一个足球小技巧吧"],
  ["1f3c6", "为我加油", "我马上要比赛了，欢呼着给我加油吧！"],
  ["1f389", "跳一跳", "开心地跳起来庆祝进球吧！"],
  ["1f4aa", "一起热身", "踢球前怎么热身？"],
  ["1f60a", "讲个笑话", "给我讲个好笑的足球笑话吧"],
];
function ideas() {
  $("#ideas").replaceChildren();
  for (let [img, label, q] of prompts.slice(group, group + 3)) {
    let b = document.createElement("button");
    b.innerHTML = '<img alt="" src="' + img + '.svg">' + label;
    b.onclick = () => (label === "打个招呼" ? greet(intro[red]) : ask(q));
    $("#ideas").append(b);
  }
  let swap = document.createElement("button");
  swap.id = "swap";
  swap.onclick = () => {
    group = 3 - group;
    ideas();
  };
  $("#ideas").append(swap);
  icon("swap", "refresh-cw", "换一组");
}
$("#historyBtn").onclick = () => {
  let a = $("article");
  a.textContent = logs[red].length ? "" : "还没有和" + people[red] + "的对话";
  for (let m of logs[red]) {
    let b = document.createElement("b"),
      p = document.createElement("p");
    b.textContent = m.role === "user" ? "我" : people[red];
    p.textContent = m.content;
    a.append(b, p);
  }
  dialog.showModal();
  a.scrollTop = a.scrollHeight;
};
$("#closeBtn").onclick = () => dialog.close();
$("#clearBtn").onclick = () => {
  if (confirm("确定清空和" + people[red] + "的对话吗？")) {
    stop();
    logs[red] = [];
    save();
    welcome();
    dialog.close();
  }
};
const aliListen = $("#aliListen");
aliListen.checked = localStorage.getItem("cfl-ali-asr") !== "off";
aliListen.onchange = () => {
  localStorage.setItem("cfl-ali-asr", aliListen.checked ? "on" : "off");
  micState();
};
const autoSend = $("#autoSend");
autoSend.checked = localStorage.getItem("cfl-auto") !== "off";

let live = null,
  lastPartial = "",
  partialAt = 0;
function recognitionStream(id, chunks) {
  let ws,
    done = (value) => void value,
    closed = false;
  const result = new Promise((resolve) => (done = resolve));
  let connected;
  const ready = new Promise((resolve) => {
    connected = resolve;
  });
  try {
    ws = new WebSocket(
      "wss://cfl.yiyo.work/api/listen/live" +
        (aliAsr && aliListen.checked ? "?engine=ali" : ""),
    );
    ws.onopen = () => {
      if (id !== mid || closed) return ws.close();
      for (const data of chunks) ws.send(data);
      connected();
    };
    ws.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.final) done(event.text);
      else if (
        id === mid &&
        recording &&
        chunks === frames &&
        event.text &&
        event.text !== lastPartial
      ) {
        lastPartial = event.text;
        partialAt = performance.now();
        input.placeholder = event.text;
      }
    };
    ws.onclose = ws.onerror = () => done(null);
  } catch {
    done(null);
  }
  return {
    write(pcm) {
      if (ws?.readyState === 1) ws.send(pcm);
    },
    close() {
      closed = true;
      ws?.close();
      done(null);
    },
    async finish() {
      // A short utterance can finish before the mobile handshake completes.
      if (ws?.readyState === 0)
        await Promise.race([
          ready,
          result,
          new Promise((resolve) => setTimeout(resolve, 1200)),
        ]);
      if (closed || id !== mid || ws?.readyState !== 1) {
        this.close();
        return null;
      }
      ws.send("end");
      const text = await Promise.race([
        result,
        new Promise((resolve) => setTimeout(() => resolve(null), 1800)),
      ]);
      this.close();
      return text;
    },
  };
}
let track,
  node,
  source,
  capture,
  frames = [],
  parts = [],
  segmentStart = 0,
  mid = 0,
  recognition;
let wanted =
  (localStorage.getItem("cfl-handsfree") ??
    (autoSend.checked ? "on" : "off")) === "on";
let opening = false,
  epoch = 0,
  finalizing = false,
  retry,
  preroll = [],
  attack = 0,
  quiet = 0,
  background = 0.002;
const mic = $("#mic");
let micError = "";
function blockedInput() {
  return (
    document.hidden ||
    document.querySelector("dialog[open]") ||
    input.value.trim()
  );
}
function micState() {
  const device = track?.getAudioTracks()[0];
  const running = Boolean(
    device?.readyState === "live" &&
    device.enabled &&
    !device.muted &&
    capture?.state === "running",
  );
  const active = running && !blockedInput() && !finalizing;
  const rec = active && recording;
  let state = "off",
    label = micError || "麦克风关",
    hint = "点麦克风或打字";
  if (finalizing) {
    state = "processing";
    label = track ? "识别中" : "麦克风关";
    hint = "正在识别上一句";
  } else if (opening) {
    label = "连接中";
    hint = "请允许使用麦克风";
  } else if (track && !running) {
    label = "未收音";
    hint = "轻触页面恢复";
  } else if (running && !active) {
    label = "收音暂停";
    hint = "正在输入文字";
  } else if (rec) {
    state = "record";
    label = "录音中";
    hint = autoSend.checked ? "说完自动发送" : "点右侧发送";
  } else if (active) {
    state = "ready";
    label = "麦克风开";
    hint = playing && !paused ? "可说话打断" : "常开，点左侧关闭";
  }
  mic.classList.toggle("armed", running);
  mic.classList.toggle("on", rec);
  mic.dataset.state = state;
  mic.setAttribute("aria-pressed", String(running));
  mic.title = track || opening || retry ? "关闭麦克风" : "开启麦克风";
  mic.setAttribute("aria-label", label + "，" + mic.title);
  $("#micLabel").textContent = label;
  $("#micStatus").textContent = label + "，" + hint;
  if (!rec) mic.style.removeProperty("--level");
  $(".speaker small").textContent = rec
    ? "正在听"
    : finalizing
      ? "识别中"
      : paused
        ? "已暂停"
        : playing
          ? "说话中"
          : waiting
            ? "生成语音中…"
            : busy
              ? "回复中"
              : "在线";
  input.placeholder = hint;
}
new MutationObserver(() => {
  if (recording && document.querySelector("dialog[open]")) finishMic(true);
  micState();
}).observe(document.body, {
  subtree: true,
  attributes: true,
  attributeFilter: ["open"],
});
function releaseMic() {
  ++epoch;
  opening = false;
  clearTimeout(retry);
  retry = null;
  if (node) {
    node.onaudioprocess = null;
    node.disconnect();
  }
  source?.disconnect();
  track?.getTracks().forEach((t) => t.stop());
  if (capture && capture.state !== "closed") capture.close().catch(() => {});
  capture = source = node = track = null;
  micState();
}
function cancelInput() {
  const active = recording || finalizing;
  ++mid;
  recognition?.abort();
  recognition = null;
  live?.close();
  live = null;
  parts = [];
  recording = finalizing = false;
  frames = [];
  preroll = [];
  attack = quiet = 0;
  if (active) motion.idle("取消识别");
  micState();
}
// The recognizer limits a stream to 600 frames / 900 kB. Rotate only
// the ASR connection, keeping the mic and the current question intact.
async function transcribe(id, stream, chunks) {
  let text = await stream.finish();
  if (id !== mid) return;
  if (!text) {
    const pcm = new Int16Array(chunks.reduce((n, f) => n + f.length, 0));
    let offset = 0;
    for (const frame of chunks) {
      pcm.set(frame, offset);
      offset += frame.length;
    }
    const ctrl = recognition;
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const r = await fetch("https://cfl.yiyo.work/api/listen", {
        signal: ctrl.signal,
        method: "POST",
        headers: { "X-CFL": "1" },
        body: pcm,
      });
      if (!r.ok) throw Error();
      text = (await r.json()).text;
    } finally {
      clearTimeout(timer);
    }
  }
  return text || "";
}
function sealSegment() {
  if (!live) return;
  parts.push(transcribe(mid, live, frames).catch(() => null));
  live = null;
  frames = [];
}
function startSegment() {
  segmentStart = performance.now();
  live = recognitionStream(mid, frames);
}
async function finishMic(cancel = false) {
  if (cancel) return cancelInput();
  if (!recording) return;
  const id = mid;
  recording = false;
  finalizing = true;
  micState();
  try {
    reply.textContent = lastPartial ? "你说：" + lastPartial : "正在识别语音…";
    motion.think("user.speech.end");
    sealSegment();
    const results = await Promise.all(parts);
    if (id !== mid) return;
    if (results.includes(null)) throw Error("Incomplete voice input");
    const text = results.join("");
    if (text.length > 1000) {
      motion.idle();
      reply.textContent = "这段话太长，请分几次说";
      return;
    }
    if (id !== mid) return;
    if (text?.trim()) ask(text, false, true);
    else {
      motion.idle();
      reply.textContent = "没有听清，请再说一次";
    }
  } catch {
    if (id === mid) {
      motion.idle();
      reply.textContent = "语音识别失败，请重试";
    }
  } finally {
    if (id === mid) {
      finalizing = false;
      parts = [];
      frames = [];
      live = null;
      micState();
    }
  }
}
function beginPhrase() {
  const buffered = preroll;
  stop();
  cancelInput();
  motion.listen();
  delete reply.dataset.retry;
  lastPartial = "";
  partialAt = 0;
  recording = true;
  frames = buffered;
  recognition = new AbortController();
  startSegment();
  micState();
}
function processFrame(pcm, rms) {
  if (finalizing || blockedInput()) {
    preroll = [];
    attack = 0;
    return;
  }
  // Keep a higher threshold during playback to avoid speaker feedback.
  const loud =
    rms >
    (playing
      ? Math.max(0.027, background * 3)
      : busy || waiting
        ? Math.max(0.012, background * 2.8)
        : Math.max(
            recording ? 0.003 : 0.0045,
            background * (recording ? 1.6 : 2.3),
          ));
  if (!recording) {
    if (!wanted) return;
    preroll.push(pcm);
    while (preroll.length > 10) preroll.shift();
    if (!loud && !playing)
      background = Math.min(0.014, 0.92 * background + 0.08 * rms);
    attack = loud
      ? attack + pcm.length
      : Math.max(0, attack - pcm.length * (playing ? 2 : 0.5));
    if (attack >= (playing || busy || waiting ? 3000 : 1500)) beginPhrase();
    return;
  }
  mic.style.setProperty("--level", Math.min(1, rms * 15).toFixed(2));
  if (!live) {
    preroll.push(pcm);
    if (preroll.length > 10) preroll.shift();
    if (!loud) return;
    frames = preroll;
    preroll = [];
    quiet = 0;
    startSegment();
    return;
  }
  frames.push(pcm);
  live.write(pcm);
  quiet = loud ? 0 : quiet + pcm.length;
  // Background sound can keep the RMS gate open after a completed phrase.
  const stable = partialAt && performance.now() - partialAt > 2800;
  if (quiet >= 24000 || (autoSend.checked && stable)) {
    if (autoSend.checked) finishMic();
    else sealSegment();
  } else if (
    frames.length >= 550 ||
    performance.now() - segmentStart >= 20000
  ) {
    sealSegment();
    startSegment();
  }
}
async function openMic() {
  if (opening || track || document.hidden) return;
  clearTimeout(retry);
  retry = null;
  const token = ++epoch;
  micError = "";
  opening = true;
  micState();
  try {
    capture = new AudioContext();
    const context = capture;
    context.resume().catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (token !== epoch || document.hidden) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    track = stream;
    background = 0.0015;
    const device = stream.getAudioTracks()[0];
    device.onmute = device.onunmute = () => {
      if (epoch !== token) return;
      if (device.muted) cancelInput();
      micState();
    };
    opening = false;
    stream.getAudioTracks()[0].onended = () => {
      if (epoch !== token) return;
      cancelInput();
      releaseMic();
      if (wanted && !document.hidden) retry = setTimeout(openMic, 1500);
    };
    source = context.createMediaStreamSource(stream);
    node = context.createScriptProcessor(2048, 1, 1);
    source.connect(node);
    node.connect(context.destination);
    let count = 0,
      converted = 0;
    node.onaudioprocess = (e) => {
      if (token !== epoch) return;
      const raw = e.inputBuffer.getChannelData(0),
        rate = context.sampleRate / 16000;
      const len = Math.floor((count + raw.length) / rate) - converted;
      const pcm = new Int16Array(len);
      let sum = 0;
      for (let i = 0; i < len; i++) {
        const x = raw[Math.max(0, Math.floor((converted + i) * rate - count))];
        pcm[i] = Math.min(1, Math.max(-1, x)) * 32767;
        sum += x * x;
      }
      converted += len;
      count += raw.length;
      processFrame(pcm, Math.sqrt(sum / len));
    };
    context.onstatechange = () => {
      if (token === epoch) micState();
    };
    context.resume().catch(() => {});
    micState();
  } catch (err) {
    if (token !== epoch) return;
    micError = err.name === "NotAllowedError" ? "未授权" : "不可用";
    releaseMic();
    input.placeholder =
      err.name === "NotAllowedError"
        ? "请在浏览器中允许麦克风权限"
        : "麦克风不可用，点按重试";
    notice(
      err.name === "NotAllowedError"
        ? "请允许麦克风访问，或使用文字输入"
        : "无法打开麦克风，请检查设备后点按重试",
    );
  }
}
function setContinuous(on) {
  wanted = on;
  localStorage.setItem("cfl-handsfree", on ? "on" : "off");
  if (on) openMic();
  else {
    // Stop the device immediately, but preserve the last utterance and any
    // ASR final already in flight. Only an explicit interruption cancels it.
    if (recording) finishMic();
    preroll = [];
    attack = quiet = 0;
    releaseMic();
  }
}
autoSend.onchange = () => {
  localStorage.setItem("cfl-auto", autoSend.checked ? "on" : "off");
  micState();
};
mic.onclick = () => {
  if (track || opening || retry) {
    const sending = recording || finalizing;
    audio();
    setContinuous(false);
    notice(
      sending ? "麦克风已关闭，正在处理最后一句" : "麦克风已关闭，再点一次开启",
    );
  } else {
    audio();
    setContinuous(true);
  }
};
function unlockVoice(e) {
  if (e.target.closest?.("#mic")) return;
  if (track || opening || waiting || wanted) {
    if (capture && capture.state !== "running")
      capture.resume().catch(() => {});
    if (!paused) audio();
  }
}
document.addEventListener("pointerdown", unlockVoice);
document.addEventListener("keydown", unlockVoice);
document.addEventListener("touchend", unlockVoice, { passive: true });
document.addEventListener("click", unlockVoice);
function backgroundMic() {
  cancelInput();
  releaseMic();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) backgroundMic();
  else if (wanted) openMic();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted && wanted) openMic();
});
$("#pause").onclick = async () => {
  if (!playing) return;
  const v = version;
  if (paused) await ctx.resume();
  else await ctx.suspend();
  if (v !== version) return;
  paused = ctx.state !== "running";
  motion.pause(paused);
  buttons();
};
function updateMode() {
  $("#switcher").textContent = motion.enabled ? "3D" : "视频";
  canvas.title = motion.enabled
    ? "点击打招呼"
    : "点击打招呼，拖动旋转，滚轮缩放";
}
motion.onFallback = () => {
  if (daily) {
    document.body.classList.add("daily-error");
    $("#helloDaily").textContent = "重新加载";
    $("#helloDaily").onclick = () => location.reload();
    notice("日常版视频加载失败，请重新加载");
    return;
  }
  ensureArena();
  updateMode();
  notice("视频暂不可用，已恢复原角色");
};
$("#switcher").onclick = () => {
  if (!motion.items.length)
    return motion
      .init()
      .then(() => {
        library();
        select(red);
      })
      .catch(() => notice("请检查网络后重试"));
  motion.enabled = !motion.enabled;
  if (!motion.enabled) ensureArena();
  select(red);
};
$("#grid").addEventListener(
  "click",
  () => {
    if (motion.enabled) $("#switcher").click();
  },
  true,
);
function library() {
  $("#clips").replaceChildren();
  for (const a of motion.items.filter(
    (a) => !["think", "listen", "speak", "idle"].includes(a.category),
  )) {
    const b = document.createElement("button");
    b.textContent = a.name.split("｜").pop();
    b.onclick = () => {
      $("#motions").close();
      motion.enabled = true;
      select(a.character === "xiaosaisai" ? 1 : 0);
      motion.trigger(a);
    };
    $("#clips").append(b);
  }
}
input.addEventListener("input", () => {
  if (recording || finalizing) finishMic(true);
  micState();
});
ideas();
if (wanted) openMic();
const use3D = !daily && query.get("mode") === "3d";
if (use3D) ensureArena();
select(query.get("role") === "xiaosaisai" ? 1 : 0);
window.addEventListener("pagehide", () => {
  stop();
  backgroundMic();
  motion.cancel();
  motion.stage.clear();
});
motion
  .init(!use3D)
  .then(() => {
    library();
    updateMode();
  })
  .catch((e) => {
    console.error(e);
    motion.onFallback();
  });
