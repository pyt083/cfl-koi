// Track coordinates are measured on the 960x1080 colour half before resizing.
// Use the same audio clock as the 3D renderer. Retain the original smile at rest.
export class Mouth {
  constructor() {
    const layer = document.createElement("canvas");
    layer.width = 200;
    layer.height = 144;
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText =
      "position:fixed;left:0;top:0;pointer-events:none;z-index:1;transform-origin:0 0";
    document.querySelector("#film").after(layer);
    this.canvas = layer;
    this.context = layer.getContext("2d");
    this.close();
  }
  close() {
    this.canvas.hidden = true;
    this.level = 0;
  }
  draw(video, track, left, top, width, height, screen) {
    const sample = window.readSpeech?.();
    if (!sample || window.motion.stage.paused || !sample[0])
      return this.close();
    const [amplitude, rounding] = sample;
    const i = Math.min(track.length - 1, Math.floor(video.currentTime * 24));
    const [x, y] = track[i];
    this.level = Math.min(1, 0.35 * this.level + 0.85 * amplitude);
    if (this.level < 0.045) return this.close();
    const sx = innerWidth / screen.width,
      sy = innerHeight / screen.height;
    const px = (left + ((x - 50) * width) / 960) * sx;
    const py = (top + ((y - 26) * height) / 1080) * sy;
    this.canvas.style.transform =
      "translate(" +
      px +
      "px," +
      py +
      "px) scale(" +
      (width * sx) / 1920 +
      "," +
      (height * sy) / 2160 +
      ")";
    const c = this.context;
    c.setTransform(2, 0, 0, 2, 100, 52);
    c.clearRect(-50, -26, 100, 72);
    const open = 4 + 27 * this.level;
    const w = 32 + 4 * this.level - Math.max(0, Math.min(1, rounding)) * 11;
    const edge = -3;
    c.save();
    c.beginPath();
    c.moveTo(-w, edge);
    c.quadraticCurveTo(0, 5 - open * 0.29, w, edge);
    c.bezierCurveTo(w * 0.78, open * 1.16, -w * 0.78, open * 1.16, -w, edge);
    c.closePath();
    const g = c.createLinearGradient(0, -4, 0, open);
    g.addColorStop(0, "#36141b");
    g.addColorStop(1, "#a43b44");
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = "#803431";
    c.lineWidth = 1.7;
    c.stroke();
    c.clip();
    c.fillStyle = "#ff8a8a";
    c.beginPath();
    c.ellipse(0, open * 0.85, w * 0.74, open * 0.36, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#fff6ed";
    c.beginPath();
    c.moveTo(-w * 0.86, -10);
    c.lineTo(w * 0.86, -10);
    c.lineTo(w * 0.86, -1);
    c.quadraticCurveTo(0, Math.min(7, open * 0.5), -w * 0.86, -1);
    c.fill();
    c.restore();
    this.canvas.hidden = false;
  }
}
