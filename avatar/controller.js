import { Stage } from "./player.js?v=day1";
export function intent(q) {
  const matches = /** @type {Array<[RegExp,string]>} */ ([
    [/难过|累|不开心|失落|输掉|失败|紧张|伤心|没通过/, "comfort"],
    [/好运|祝福|传球/, "luck"],
    [/守住|守护|联联守|扑救/, "guard"],
    [/冲呀|赛赛冲|突破|冲刺/, "rush"],
    [/庆祝|通过了|成功|完成|进球了|好消息|赢了|进步|答对|太棒/, "happy"],
    [/鼓励|加+油|挑战|坚持/, "encourage"],
    [/你好|嗨|招呼|欢迎/, "hello"],
    [/合作|碰拳|团队/, "team"],
    [/口号|品牌|双锦鲤/, "brand"],
    [
      /补水|规则|足球|越位|讲解|什么|介绍|活动|怎么|为什么|如何|科普/,
      "explain",
    ],
  ]);
  for (const [test, k] of matches) if (test.test(q)) return k;
  return "";
}
function pick(arr) {
  let r = Math.random() * arr.reduce((s, a) => s + a.weight, 0);
  return arr.find((a) => (r -= a.weight) < 0) || arr[0];
}
export class Motion {
  constructor() {
    this.daily = false;
    this.hint = "";
    this.onFallback = () => {};
    this.channels = [0, 1].map((i) => ({
      voice: i,
      queue: [],
      audio: false,
      emotion: "neutral",
      lip: "none",
      timer: null,
      asset: null,
    }));
    this.mode = 0;
    this.state = "INITIALIZING";
    this.events = [];
    this.times = new Map();
    this.timers = [];
    this.items = [];
    this.serial = 0;
    this.stage = new Stage(document.querySelector("#film"), (e) =>
      this.error(e),
    );
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.cancel();
        this.stage.freeze();
      } else {
        this.stage.resume();
        if (this.state === "IDLE") this.schedule();
      }
    });
    window.addEventListener("offline", () => {
      if (this.priority < 70)
        this.go([this.base], "OFFLINE", 10, "网络断开", true);
    });
    window.addEventListener("online", () => {
      if (!this.enabled && this.state === "ERROR") {
        this.enabled = true;
        this.reset(this.mode);
      } else if (this.priority < 70) this.idle("online");
    });
    window.addEventListener("pagehide", () => {
      this.cancel();
      this.stage.clear();
    });
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) this.idle("恢复");
    });
  }
  async init(enable = true) {
    if (this.daily) {
      this.items = await Promise.all(
        ["lian", "sai"].map(async (key) => {
          const response = await fetch("./daily/" + key + ".json?v=1");
          if (!response.ok) throw Error("日常版资源加载失败");
          return response.json();
        }),
      );
      this.enabled = true;
      this.reset(this.mode);
      return;
    }
    const get = async (file) =>
      (
        await fetch("./avatar/avatar-motion-" + file + ".json", {
          cache: "no-store",
        })
      ).json();
    const [data, config] = await Promise.all([get("manifest"), get("config")]);
    data.assets = data.assets.filter((a) =>
      ["xiaolianlian", "xiaosaisai"].includes(a.character),
    );
    this.data = data;
    this.config = config;
    this.items = data.assets.map((a) => ({ ...a, ...config[a.id] }));
    this.enabled = enable;
    this.reset(this.mode);
  }
  log(reason) {
    this.reason = reason;
    this.events.push([
      new Date().toLocaleTimeString(),
      this.state,
      reason,
      this.assets?.map((a) => a.code),
    ]);
    if (this.events.length > 60) this.events.shift();
  }
  cancel() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    for (const c of this.channels) {
      clearTimeout(c.timer);
      c.timer = null;
    }
  }
  get base() {
    return [1, 6, 11][this.mode];
  }
  choose(n) {
    if (typeof n === "object") return this.items.find((a) => a.id === n.id);
    const all = this.items.filter((a) => a.code === n);
    return all.find((a) => a.defaultIdle) || pick(all);
  }
  reset(mode) {
    this.split = false;
    this.mode = mode === 1 ? 1 : 0;
    this.cancel();
    this.plan = null;
    this.stage.paused = false;
    this.serial++;
    if (!this.enabled) {
      this.state = "3D";
      this.stage.clear();
      return;
    }
    this.idle("角色切换");
  }
  go(codes, state, p, why, force = false, once = false) {
    if (!this.enabled || (!force && this.priority > p)) return;
    // Both microphone and TTS states reuse the same take without rewinding.
    if (this.daily) {
      const asset = this.choose(this.base);
      this.cancel();
      this.state = state;
      this.priority = p;
      this.assets = [asset];
      this.log(why);
      this.stage.paused = false;
      if (
        this.stage.active[0]?.asset === asset &&
        !this.stage.pending?.length
      ) {
        this.stage.resume();
      } else if (!this.stage.pending?.includes(asset.id)) {
        this.stage.show([asset], () => {});
      }
      return;
    }
    const assets = codes.map((n) => this.choose(n));
    if (assets.some((a) => !a)) {
      if (state === "IDLE") {
        this.state = "ERROR";
        return this.error(Error("缺少待机"));
      }
      if (
        codes.length === 2 &&
        state.startsWith("SPEAKING") &&
        this.choose(29 + this.speaker)
      )
        return this.go([29 + this.speaker], state, p, why, true);
      return this.go([this.base], "IDLE", 10, "缺少动作 " + codes, true);
    }
    this.cancel();
    this.stage.paused = false;
    this.priority = p;
    this.state = state;
    this.assets = assets;
    this.log(why);
    this.channels.forEach((c, i) => {
      const a = assets.find(
        (a) =>
          a.character === ["xiaolianlian", "xiaosaisai"][i] ||
          a.character === "duo",
      );
      c.asset = a?.code;
      c.audio = !!a && state.startsWith("SPEAKING") && i === this.speaker;
      c.lip = c.audio ? "tts-gated" : "none";
      c.emotion = c.audio ? this.plan?.k || a.emotion : a?.emotion;
      c.queue =
        this.plan && this.speaker === i && this.plan.action
          ? [this.plan.action]
          : [];
    });
    const id = ++this.serial;
    this.stage
      .show(
        assets,
        () => {
          if (id !== this.serial) return;
          if (this.mode === 2 && [12, 13, 14, 15].includes(assets[0].code))
            this.split = true;
          this.idle("动作完成");
        },
        once,
      )
      .then(() => {
        if (id !== this.serial || document.hidden) return;
        if (state === "IDLE") {
          this.schedule();
          this.warm([[17, 23, 32][this.mode], [18, 24, 11][this.mode]]);
        } else if (state === "THINKING" && this.plan)
          this.warm(this.plan.codes);
        else if (!assets[0].loop) this.warm([this.base]);
      });
  }
  error(e) {
    this.log(String(e));
    const f =
      this.mode === 2 &&
      this.state.startsWith("SPEAKING") &&
      this.assets?.length === 2
        ? 29 + this.speaker
        : this.assets?.[0]?.fallback;
    if (this.state !== "ERROR" && this.choose(f)) {
      this.go([f], "ERROR", this.priority, "备用动作", true);
      if (this.priority < 70)
        this.timers.push(setTimeout(() => this.idle("恢复"), 6000));
      return;
    }
    this.enabled = false;
    this.state = "ERROR";
    this.stage.clear();
    this.cancel();
    this.onFallback?.();
  }
  warm(codes) {
    if (this.daily) return;
    if (this.stage.mobile) return;
    if (this.enabled)
      for (const n of codes) {
        const a = this.choose(n);
        if (a && !this.stage.pending?.length) this.stage.load(a);
      }
  }
  idle(why = "待机") {
    this.go(
      this.mode === 2 && this.split && this.choose(1) && this.choose(6)
        ? [1, 6]
        : [this.base],
      "IDLE",
      10,
      why,
      true,
    );
  }
  schedule() {
    if (this.daily) return;
    this.cancel();
    if (document.hidden || !this.enabled) return;
    const schedule = (pool, period, side = -1) => {
      const callback = () => {
        if (this.state !== "IDLE" || document.hidden) return;
        const list = this.items.filter(
          (a) =>
            pool.includes(a.code) &&
            a.weight &&
            this.available(a) &&
            a.code !== this.last,
        );
        const a = pick(list);
        if (!a || a.category === "idle") {
          schedule(pool, period, side);
          return;
        }
        if (side !== -1) {
          this.last = a.code;
          this.times.set(a.id, Date.now());
          this.go(side === 0 ? [a, 6] : [1, a], a.state, 20, "独立待机");
          return;
        }
        this.last = a.code;
        this.trigger(a, "随机待机", a.character === "duo" ? 40 : 20);
      };
      const timer = setTimeout(callback, period * (1 + Math.random()));
      if (side === -1) this.timers = [timer];
      else this.channels[side].timer = timer;
    };
    if (this.mode === 2) {
      schedule([11, 12, 13, 14], 45000);
      if (this.split) {
        schedule([1, 2, 3], 15000, 0);
        schedule([6, 7, 8], 15000, 1);
      }
    } else schedule(this.mode ? [6, 7, 8, 9, 10] : [1, 2, 3, 4, 5], 15000);
  }
  available(a) {
    return Date.now() - (this.times.get(a.id) || 0) >= a.cooldown * 1000;
  }
  trigger(a, why = "手动动作", p = a?.priority, debug = false) {
    if (
      !a ||
      (!debug &&
        (a.category === "speak" ||
          this.priority >= 70 ||
          (!this.available(a) && why !== "手动动作")))
    )
      return false;
    if (!debug && p < this.priority) return false;
    if (!debug) this.times.set(a.id, Date.now());
    this.go([a], a.state, p, why, debug, true);
    return true;
  }
  listen() {
    this.plan = null;
    this.go(
      [[17, 23, 32][this.mode]],
      "LISTENING",
      90,
      "user.speech.start",
      true,
    );
  }
  think(why) {
    this.go(
      this.mode === 2 ? [20, 26] : [this.mode ? 26 : 20],
      "THINKING",
      70,
      why,
      true,
    );
  }
  prepare(i, q, text) {
    if (this.enabled && this.mode !== i) this.reset(i);
    const k =
      intent(q) ||
      (q
        ? intent(text) ||
          {
            冲刺: "rush",
            扑救: "guard",
            欢迎: "hello",
            欢呼: "happy",
            惊喜: "happy",
            传球: "luck",
          }[this.hint]
        : "");
    this.speaker = i;
    const n = i
      ? { happy: 28, encourage: 27, rush: 27, explain: 25 }[k] || 24
      : { comfort: 21, explain: 19, happy: 22, encourage: 22 }[k] || 18;
    const action = {
      happy: i ? 10 : 5,
      guard: i ? undefined : 4,
      rush: i ? 9 : undefined,
    }[k];
    const codes = this.mode === 2 ? (i ? [17, n] : [n, 23]) : [n];
    this.plan = { codes: codes.map((x) => this.choose(x) || x), action, k, n };
    if (this.state !== "THINKING") this.think("tts.request");
    this.warm(this.plan.codes);
  }
  start() {
    const a = this.plan;
    if (this.mode === 2) this.split = true;
    if (a)
      this.go(
        a.codes,
        this.choose(a.n)?.state || "SPEAKING",
        80,
        "tts.audio.start " + a.k,
        true,
      );
  }
  pause(paused) {
    if (!this.enabled) return;
    this.channels.forEach((c) => {
      if (c.lip !== "none") c.audio = !paused;
    });
    this.stage.paused = paused;
    if (paused) this.stage.freeze();
    else this.stage.resume();
    this.log(paused ? "tts.audio.pause" : "tts.audio.resume");
  }
  end() {
    if (this.daily) {
      this.plan = null;
      this.idle("tts.audio.end");
      return;
    }
    const n = this.plan?.action;
    this.plan = null;
    this.idle("tts.audio.end");
    if (n) {
      const a = this.choose(n);
      if (a && this.available(a) && this.mode === 2 && (n === 4 || n === 9)) {
        this.times.set(a.id, Date.now());
        this.go(n === 4 ? [a, 6] : [1, a], a.state, 60, "专属动作", true);
      } else this.trigger(a, "语义反馈", 50);
    }
  }
  interrupt() {
    this.plan = null;
    this.stage.paused = false;
    if (this.enabled) {
      this.state = "INTERRUPTED";
      this.log("user.interrupt");
      this.idle("取消");
    }
  }
}
