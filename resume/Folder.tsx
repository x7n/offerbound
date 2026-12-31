import { useId, useRef, useState, type ReactNode } from "react";

export function Folder({
  name,
  description,
  activity,
  count,
  actions,
  children,
  initial = false,
}: {
  name: string;
  description: string;
  activity?: string;
  count: number;
  actions?: ReactNode;
  children: ReactNode;
  initial?: boolean;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const state = useRef({ frame: 0, value: initial ? 1 : 0 });
  const [open, setOpen] = useState(initial);
  const [visible, setVisible] = useState(initial);
  function toggle() {
    const body = panel.current!;
    const parent = body.parentElement!;
    const motion = state.current;
    cancelAnimationFrame(motion.frame);
    const from = motion.value,
      target = open ? 0 : 1;
    setOpen(!open);
    setVisible(true);
    body.hidden = false;
    body.inert = true;
    body.dataset.folding = "true";
    const start = performance.now();
    const duration =
      (open ? 620 : 710) * Math.max(0.38, Math.abs(target - from));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    function animate(now: number) {
      if (!body.isConnected) return;
      const progress = reduced.matches
        ? 1
        : Math.min(1, Math.max(0, (now - start) / duration));
      motion.value =
        from + ((target - from) * (1 - Math.cos(progress * Math.PI))) / 2;
      const depth = 1 - motion.value;
      parent.style.transform =
        progress === 1
          ? ""
          : `rotateY(${-9 * Math.sin(Math.PI * motion.value)}deg)`;
      let hinge = 0;
      const sheets = Array.from(body.children, (child) => {
        const card = child.firstElementChild as HTMLElement;
        return { sheet: child as HTMLElement, card, height: card.offsetHeight };
      });
      // Each bottom edge is the next top edge, even with unequal card heights.
      for (const [i, { sheet, card, height }] of sheets.entries()) {
        const angle = depth * 88 * (i % 2 === 0 ? -1 : 1);
        const radians = (angle * Math.PI) / 180;
        // Equal depth per pair keeps long editor sheets behind the cover.
        const depthScale =
          Math.min(
            90,
            sheets[i - (i % 2)].height,
            sheets[i - (i % 2) + 1]?.height ?? height,
          ) / Math.max(1, height);
        sheet.style.height =
          progress === 1 ? "" : height * Math.cos(radians) + "px";
        card.style.transform =
          progress === 1
            ? ""
            : `translateZ(${hinge}px) scaleZ(${depthScale}) rotateX(${angle}deg)`;
        card.style.setProperty(
          "--crease",
          String(progress === 1 ? 0 : Math.min(0.85, depth * 0.94)),
        );
        hinge += height * depthScale * Math.sin(radians);
      }
      if (progress < 1) motion.frame = requestAnimationFrame(animate);
      else {
        delete body.dataset.folding;
        body.inert = !target;
        setVisible(!!target);
      }
    }
    animate(start);
  }
  return (
    <section className="folder">
      <button
        className="company-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
      >
        <span className="process">
          <strong>{name || "Company unknown"}</strong>
          <small>{description || "Role unknown"}</small>
          {activity && <small>{activity}</small>}
        </span>
        <span className="pill">
          {count} {count === 1 ? "story" : "stories"}
        </span>
        <span className="chevron" aria-hidden="true">
          ›
        </span>
      </button>
      {actions}
      <div className="folder-body" id={id} hidden={!visible} ref={panel}>
        {children}
      </div>
    </section>
  );
}

export function Sheet({ children }: { children: ReactNode }) {
  return (
    <div className="fold-sheet">
      <article className="card">{children}</article>
    </div>
  );
}
