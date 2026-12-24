// Optical membrane in its own layer. Playback progress alternates writing
// and erasing the ring, so a loop seam never jumps from a full circle to zero.
const TAU = 2 * Math.PI;
export class Membrane {
  private ctx = (document.getElementById("membrane") as HTMLCanvasElement).getContext("2d")!;
  private last = 0;
  private parity = false;
  private v = 0;
  private shear = 0;
  private angle = 0;
  private stamp = 0;
  private glow = "#bba4ec";
  private mint = "#5eead4";
  refresh() {
    const colors = getComputedStyle(document.documentElement);
    this.glow = colors.getPropertyValue("--glow");
    this.mint = colors.getPropertyValue("--signal");
  }
  push(x: number, y: number, force: number) {
    this.v = Math.min(420, this.v + force);
    this.angle = Math.atan2(y, x);
  }
  swipe(e: PointerEvent) {
    const speed = Math.hypot(e.movementX, e.movementY) / Math.max(4, e.timeStamp - this.stamp);
    this.stamp = e.timeStamp;
    if (Math.hypot(e.clientX - innerWidth / 2, e.clientY - innerHeight * 0.49) < 235 && speed > 0.42)
      this.push(e.movementX, e.movementY, speed * 64);
  }
  draw(dt: number, progress: number, time: number, animated: boolean) {
    if (this.last > 0.72 && progress < 0.28) this.parity = !this.parity;
    this.last = progress;
    this.v -= this.shear * 190 * dt;
    this.v *= Math.exp(-10 * dt);
    this.shear += this.v * dt;
    const c = this.ctx;
    c.clearRect(0, 0, 480, 480);
    c.save();
    c.translate(240, 240);
    const amp = animated ? this.shear : 0,
      base = 190 + (animated ? Math.sin(time * 0.0016) * 2 : 0);
    for (let layer = -1; layer <= 1; layer++) {
      c.beginPath();
      for (let j = 0; j <= 128; j++) {
        const t = (j * TAU) / 128,
          a = t - this.angle;
        const r = base + amp * (0.76 * Math.cos(2 * a) + 0.22 * Math.cos(3 * a)) + layer * (1.8 + amp * 0.16);
        c.lineTo(Math.cos(t) * r + layer * amp * 0.15, Math.sin(t) * r);
      }
      c.closePath();
      if (!layer) {
        const g = c.createRadialGradient(-22, -40, 62, 0, 0, 190);
        g.addColorStop(0, "#908cff04");
        g.addColorStop(0.84, "#9582fc20");
        g.addColorStop(1, "#bbadff55");
        c.fillStyle = g;
        c.fill();
      }
      c.strokeStyle = layer < 0 ? this.mint : layer ? this.glow : "#ffffff99";
      c.lineWidth = 1.7;
      c.stroke();
    }
    const t0 = -Math.PI / 2,
      t = t0 + progress * TAU,
      r = base + 15.5;
    const g = c.createLinearGradient(-r, 0, r, 0);
    g.addColorStop(0, this.glow);
    g.addColorStop(1, this.mint);
    c.lineWidth = 3;
    c.strokeStyle = g;
    c.beginPath();
    c.arc(0, 0, r, this.parity ? t : t0, this.parity ? t0 + TAU : t);
    c.stroke();
    c.shadowColor = this.mint;
    c.shadowBlur = 12;
    c.fillStyle = this.mint;
    c.beginPath();
    c.arc(Math.cos(t) * r, Math.sin(t) * r, 4.5, 0, TAU);
    c.fill();
    c.restore();
  }
}
