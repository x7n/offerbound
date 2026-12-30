import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

const { PI, sin, cos } = Math;
const turn = 2 * PI;

// Each strand follows the same three-lobed ring, offset around its tube.
function drawOrbit(ctx: CanvasRenderingContext2D, phase: number, colors: string[]) {
  const canvas = ctx.canvas;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio, 2);
  if (
    canvas.width !== Math.round(width * scale) ||
    canvas.height !== Math.round(height * scale)
  ) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const x = width * 0.56;
  const y = height / 2;
  const size = Math.min(width * 0.35, height * 0.378);
  const gradient = ctx.createLinearGradient(-size, -size, size, size);
  colors.forEach((color, index) =>
    gradient.addColorStop(index / 3, color),
  );
  ctx.fillStyle = colors[1];
  for (let i = 1; i < 92; i++) {
    ctx.globalAlpha = 0.26 + 0.22 * sin(i + phase * 3);
    const side = i % 7 ? 1 : 2;
    ctx.fillRect(
      ((sin(i * 321.53) + 1) * width) / 2,
      ((i * 0.618) % 1) * height,
      side,
      side,
    );
  }

  ctx.translate(x, y);
  ctx.strokeStyle = gradient;
  for (let strand = 0; strand < 76; strand++) {
    const offset = (turn * strand) / 75;
    ctx.globalAlpha = 0.31 + 0.12 * sin(offset + phase);
    ctx.lineWidth = strand % 15 ? 0.82 : 1.5;
    ctx.beginPath();
    for (let j = 0; j <= 180; j++) {
      const angle = (turn * j) / 180;
      const twist = 3 * angle + phase;
      const radius =
        size * (0.78 + 0.172 * cos(twist + offset) + 0.1 * cos(twist));
      ctx.lineTo(
        radius * cos(angle) + size * 0.16 * sin(twist + offset),
        radius * sin(angle) * 0.92 + size * 0.173 * cos(twist + offset + 0.6),
      );
    }
    ctx.stroke();
  }
  const ring = size * 1.19;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, ring, 0, turn);
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const angle = phase + (i * turn) / 3;
    ctx.fillStyle = i === 1 ? colors[0] : colors[1];
    ctx.beginPath();
    ctx.arc(ring * cos(angle), ring * sin(angle), i ? 2 : 3.5, 0, turn);
    ctx.fill();
  }
}

export default function Orbit() {
  const ref = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0.5);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let visible = false;
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const palette = () => getComputedStyle(canvas).getPropertyValue("--orbit").trim().split(/\s+/);
    let colors = palette();
    const render = () => drawOrbit(ctx, phase.current, colors);
    const recolor = () => {
      colors = palette();
      render();
    };
    const appearance = new MutationObserver(recolor);
    appearance.observe(document.documentElement, { attributeFilter: ["data-appearance"] });
    scheme.addEventListener("change", recolor);
    const tick = (time: number) => {
      if (time - last >= 45) {
        phase.current += Math.min(time - last, 100) * 0.00025;
        last = time;
        render();
      }
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      render();
      if (visible && !paused && !reduced.matches)
        frame = requestAnimationFrame(tick);
    };
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    const resize = new ResizeObserver(render);
    visibility.observe(canvas);
    resize.observe(canvas);
    reduced.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      appearance.disconnect();
      scheme.removeEventListener("change", recolor);
      visibility.disconnect();
      resize.disconnect();
      reduced.removeEventListener("change", update);
    };
  }, [paused]);

  return (
    <>
      <canvas ref={ref} aria-hidden="true" />
      <button
        className="motion"
        aria-label={paused ? "Play orbit" : "Pause orbit"}
        onClick={() => setPaused(!paused)}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    </>
  );
}
