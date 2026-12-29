import { Mouth } from "./mouth.js";
const mobile =
  matchMedia("(pointer:coarse)").matches ||
  /Android|iPhone|iPad|MicroMessenger|HarmonyOS/i.test(navigator.userAgent);
function compositor(canvas) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) {
    const ctx = canvas.getContext("2d"),
      tmp = document.createElement("canvas"),
      c = tmp.getContext("2d", { willReadFrequently: true });
    return {
      clear: () => ctx.clearRect(0, 0, canvas.width, canvas.height),
      draw(v, a, x, y, w, h) {
        const W = (tmp.width = v.videoWidth),
          H = (tmp.height = v.videoHeight);
        c.drawImage(v, 0, 0);
        const img = c.getImageData(0, 0, W, H),
          p = img.data;
        for (let i = 0; i < p.length; i += 4)
          if (i % (4 * W) < 2 * W) p[i + 3] = p[i + 2 * W];
        c.putImageData(img, 0, 0);
        ctx.drawImage(tmp, 0, 0, W / 2, H, x, y, w, h);
      },
    };
  }
  const p = gl.createProgram();
  function shader(type, s) {
    const m = gl.createShader(type);
    gl.shaderSource(m, s);
    gl.compileShader(m);
    if (!gl.getShaderParameter(m, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(m));
    gl.attachShader(p, m);
  }
  shader(
    gl.VERTEX_SHADER,
    "attribute vec2 pos;varying vec2 uv;void main(){uv=(pos*vec2(1.,-1.)+1.)*.5;gl_Position=vec4(pos,0.,1.);}",
  );
  shader(
    gl.FRAGMENT_SHADER,
    `#ifdef GL_FRAGMENT_PRECISION_HIGH
 precision highp float;
 #else
 precision mediump float;
 #endif
  varying vec2 uv;
 uniform sampler2D tex;uniform vec3 key;uniform vec3 tune;
 void main(){
 vec2 t=vec2(uv.x*.5,uv.y);
 vec3 c=texture2D(tex,t).rgb;
 float m=texture2D(tex,t+vec2(.5,0.)).r;
 float alpha=smoothstep(tune.x-tune.y,tune.x+tune.y,m);
 vec3 spill=max(key-vec3(min(key.r,min(key.g,key.b))),0.);
 c=clamp(c-spill*tune.z*(1.-alpha)*(1.-smoothstep(.05,.52,distance(c,key))),0.,1.);
 gl_FragColor=vec4(c*alpha,alpha);}`,
  );
  gl.linkProgram(p);
  gl.useProgram(p);
  const loc = gl.getAttribLocation(p, "pos");
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const key = gl.getUniformLocation(p, "key"),
    tune = gl.getUniformLocation(p, "tune");
  return {
    clear: () => gl.clear(gl.COLOR_BUFFER_BIT),
    draw(v, a, x, y, w, h) {
      gl.viewport(x, canvas.height - y - h, w, h);
      gl.uniform3fv(
        key,
        a.chromaKeyColor.match(/\w\w/g).map((x) => parseInt(x, 16) / 255),
      );
      gl.uniform3f(
        tune,
        a.threshold ?? 0.5,
        a.feather ?? 0.46,
        a.spill ?? 0.45,
      );
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
export class Stage {
  constructor(canvas, onError) {
    this.mobile = mobile;
    this.paused = false;
    this.canvas = canvas;
    this.renderer = compositor(canvas);
    this.pool = new Map();
    this.active = [];
    this.id = 0;
    this.fail = onError;
    this.prompt = /** @type {HTMLButtonElement} */ (
      document.querySelector("#playFilm")
    );
    this.unlock = () => {
      if (this.paused || document.hidden) return;
      for (const v of this.current()) if (v.paused) this.play(v, this.id);
    };

    document.addEventListener("WeixinJSBridgeReady", this.unlock);
    document.addEventListener("touchend", this.unlock);
    document.addEventListener("click", this.unlock);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.unlock();
    });
    canvas.onwebglcontextlost = (e) => {
      e.preventDefault();
      onError(Error("WebGL lost"));
    };
    canvas.onwebglcontextrestored = () => {
      this.renderer = compositor(canvas);
    };
    this.resize = () => {
      this.dirty = true;
    };
    window.addEventListener("resize", this.resize);
    window.addEventListener("stagechange", this.resize);
  }
  current() {
    return this.pending?.length
      ? this.pending.map((k) => this.pool.get(k)).filter(Boolean)
      : this.active;
  }
  play(v, id) {
    if (document.hidden || this.paused) return;
    const blocked = (e) => {
      if (
        id !== this.id ||
        !this.current().includes(v) ||
        e.name === "AbortError"
      )
        return;
      if (e.name === "NotAllowedError" || e.name === "SecurityError") {
        this.prompt.hidden = false;
        return;
      }
      if (v.readyState >= 2) this.fail(e);
    };
    try {
      v.play()?.catch(blocked);
    } catch (e) {
      blocked(e);
    }
  }
  release(k) {
    const v = this.pool.get(k);
    this.pool.delete(k);
    v.cancel?.();
    v.pause();
    v.onended = v.onerror = v.onplaying = v.onpause = null;
    v.remove();
    v.removeAttribute("src");
    v.load();
  }
  load(a) {
    if (this.pool.has(a.id)) {
      const v = this.pool.get(a.id);
      v.asset = a;
      return v;
    }
    if (this.pool.size >= 4)
      for (const [k, v] of this.pool)
        if (!this.active.includes(v) && !this.pending?.includes(k)) {
          this.release(k);
          break;
        }
    if (this.pool.size >= 4) throw Error("视频缓冲已满");
    const v = document.createElement("video");
    v.asset = a;
    v.muted = v.defaultMuted = v.playsInline = true;
    for (const key of [
      "muted",
      "playsinline",
      "webkit-playsinline",
      "x5-playsinline",
      "disablepictureinpicture",
    ])
      v.setAttribute(key, "");
    v.setAttribute("x5-video-player-type", "h5-page");
    v.setAttribute("x5-video-player-fullscreen", "false");
    v.setAttribute("aria-hidden", "true");
    v.style.cssText =
      "position:fixed;top:1px;left:1px;width:2px;height:2px;opacity:.001;pointer-events:none";
    document.body.appendChild(v);
    v.preload = "auto";
    v.onplaying = () => {
      if (this.current().includes(v)) this.prompt.hidden = true;
    };
    v.onpause = () => {
      if (
        !document.hidden &&
        !this.paused &&
        !v.ended &&
        v.paused &&
        this.current().includes(v)
      )
        this.prompt.hidden = false;
    };
    v.ready = new Promise((ok, bad) => {
      let remaining = 20;
      const timer = setInterval(() => {
        if (
          document.hidden ||
          (!this.prompt.hidden && this.current().includes(v))
        )
          return;
        if (v.readyState >= 2) finish(false);
        else if (--remaining <= 0) finish(true);
      }, 1000);
      function finish(err) {
        clearInterval(timer);
        v.onloadeddata = v.onerror = v.cancel = null;
        if (err) bad(Error("加载失败 " + a.name));
        else ok();
      }
      v.onloadeddata = () => finish(false);
      v.onerror = v.cancel = () => finish(true);
    });
    v.ready.catch(() => {
      if (this.pool.get(a.id) === v) this.release(a.id);
    });
    const net = navigator["connection"];
    const lite =
      mobile ||
      net?.saveData ||
      /2g|3g/.test(net?.effectiveType) ||
      navigator["deviceMemory"] <= 3 ||
      navigator.hardwareConcurrency <= 3;
    this.pool.set(a.id, v);
    v.src = lite && a.litePath ? a.litePath : a.filePath;
    v.load();
    return v;
  }
  freeze() {
    this.mouth?.close();
    cancelAnimationFrame(this.frame);
    for (const v of this.pool.values()) if (!v.paused) v.pause();
  }
  async show(assets, end, once = false) {
    const id = ++this.id;
    this.freeze();
    this.mouth?.close();
    this.prompt.hidden = true;
    clearTimeout(this.playCheck);
    this.pending = assets.map((a) => a.id);
    try {
      if (mobile) {
        for (const k of this.pool.keys())
          if (!this.pending.includes(k)) this.release(k);
        this.active = [];
      }
      const next = assets.map((a) => this.load(a));
      // Ask for playback inside the tap handler, before awaiting the first frame.
      for (const v of next) {
        v.loop = !once && v.asset.loop;
        if (v.readyState >= 1 && ((!v.loop && v.currentTime > 0.01) || v.ended))
          v.currentTime = 0;
        this.play(v, id);
      }
      this.playCheck = setTimeout(() => {
        if (
          id === this.id &&
          !this.paused &&
          !document.hidden &&
          next.some((v) => v.paused && !v.ended)
        )
          this.prompt.hidden = false;
      }, 1600);
      await Promise.all(next.map((v) => v.ready));
      if (id !== this.id) return;
      this.active = next;
      this.pending = [];
      for (const v of next) {
        v.loop = !once && v.asset.loop;
        v.onended = () => {
          if (id === this.id) end();
        };
        v.onerror = () => {
          if (id === this.id) {
            this.release(v.asset.id);
            this.fail(Error(v.asset.name));
          }
        };
      }
      this.dirty = true;
      this.resume();
    } catch (e) {
      if (id === this.id) this.fail(e);
    }
  }
  resume() {
    if (
      document.hidden ||
      this.paused ||
      !this.active.length ||
      this.pending?.length
    )
      return;
    const id = this.id;
    this.unlock();
    cancelAnimationFrame(this.frame);
    let last = -99;
    const tick = (t) => {
      if (id !== this.id) return;
      this.frame = requestAnimationFrame(tick);
      if (
        t - last < 39 ||
        this.active.some((v) => v.readyState < 2 || v.seeking)
      )
        return;
      last = t;
      if (!this.dirty && this.active.every((v) => v.time === v.currentTime))
        return;
      const c = this.canvas,
        r = this.renderer;
      if (this.dirty) {
        const scale = Math.min(
          devicePixelRatio,
          1.5,
          1440 / innerWidth,
          1440 / innerHeight,
        );
        if (c.width !== Math.floor(innerWidth * scale))
          c.width = innerWidth * scale;
        if (c.height !== Math.floor(innerHeight * scale))
          c.height = innerHeight * scale;
        this.dirty = false;
      }
      const W = c.width,
        H = c.height,
        small = matchMedia(
          "(max-width:900px),(max-aspect-ratio:11/10)",
        ).matches;
      const pair =
        this.active.length === 2 || this.active[0].asset.character === "duo";
      const box = window.stageBox;
      const size = box
        ? (box.height * H) / innerHeight
        : small
          ? Math.min(H * 0.42, W * (pair ? 0.675 : 0.84))
          : Math.min(H * 0.58, W * (pair ? 0.36 : 0.45));
      r.clear();
      this.active.forEach((v, i) => {
        v.time = v.currentTime;
        const a = v.asset,
          [cx, foot, height] = a.anchor,
          h = size / height,
          w = (h * a.displayWidth) / a.displayHeight;
        const center = box
          ? (box.x * W) / innerWidth
          : W * (small ? 0.5 : pair ? 0.405 : 0.46) +
            (this.active.length === 2 ? (i - 0.5) * 0.72 * size : 0);
        r.draw(
          v,
          a,
          center - w * cx,
          (box
            ? (box.y * H) / innerHeight + size / 2
            : H * (small ? 0.698 : 0.73)) -
            h * foot,
          w,
          h,
        );
        if (a.mouth) {
          this.mouth ??= new Mouth();
          const bottom = box
            ? (box.y * H) / innerHeight + size / 2
            : H * (small ? 0.698 : 0.73);
          this.mouth.draw(
            v,
            a.mouth,
            center - w * cx,
            bottom - h * foot,
            w,
            h,
            c,
          );
        }
      });
      document.body.classList.add("film");
    };
    this.frame = requestAnimationFrame(tick);
  }
  clear() {
    this.prompt.hidden = true;
    clearTimeout(this.playCheck);
    this.id++;
    this.freeze();
    this.active = [];
    this.pending = [];
    for (const k of this.pool.keys()) this.release(k);
    document.body.classList.remove("film");
  }
}
