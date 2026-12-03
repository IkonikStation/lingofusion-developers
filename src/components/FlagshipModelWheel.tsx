import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EffectiveTextModel } from "../data/promotion";
import { textModelPresentations } from "../data/pricing";
import { modelSlug, withBasePath } from "../lib/utils";
import { DiscountBadge, PromoPriceValue } from "./PromoPrice";

export function FlagshipModelWheel({ models, onOpenModel }: {
  models: EffectiveTextModel[];
  onOpenModel: (model: string) => void;
}) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const angle = useRef(0);
  const zoom = useRef<number | null>(null);
  const held = useRef(false);
  const drag = useRef<{ id: number; x: number; angle: number; moved: boolean } | null>(null);
  const resumeAt = useRef(0);
  const selected = useRef(0);
  const model = models[active] ?? models[0];

  function paint() {
    let closest = 0, front = -Infinity;
    cards.current.forEach((card, i) => {
      if (!card) return;
      const theta = (angle.current + i * 360 / models.length) * Math.PI / 180;
      const depth = Math.cos(theta);
      if (depth > front) { front = depth; closest = i; }
      const enlarged = zoom.current === i;
      const stageWidth = card.parentElement?.clientWidth ?? 1000;
      const halfWidth = card.offsetWidth * (enlarged ? 1.65 : 1) / 2;
      const orbitX = stageWidth * (50 + Math.sin(theta) * 29) / 100;
      card.style.left = `${enlarged ? Math.max(halfWidth + 8, Math.min(stageWidth - halfWidth - 8, orbitX)) : orbitX}px`;
      card.style.top = `${46 + depth * 10}%`;
      card.style.transform = `translate(-50%, -50%) perspective(900px) rotateY(${enlarged ? 0 : -Math.sin(theta) * 24}deg) scale(${enlarged ? 1.65 : .68 + (depth + 1) * .18})`;
      card.style.zIndex = enlarged ? '20' : String(Math.round((depth + 1) * 5));
      card.style.opacity = enlarged ? '1' : String(.55 + (depth + 1) * .225);
      card.dataset.enlarged = String(enlarged);
    });
    const next = zoom.current ?? closest;
    if (selected.current !== next) { selected.current = next; setActive(next); }
  }
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useLayoutEffect(() => { paintRef.current(); }, [models.length]);
  useEffect(() => {
    const stage = cards.current[0]?.parentElement;
    if (!stage) return;
    const observer = new ResizeObserver(() => paintRef.current());
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    let frame = 0, last = 0;
    function tick(now: number) {
      if (last && !paused && !reduced && !held.current && zoom.current === null && now >= resumeAt.current && !document.hidden) {
        angle.current = (angle.current + Math.min(now - last, 50) * .009) % 360;
        paintRef.current();
      }
      last = now;
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused, reduced]);

  function magnify(index: number | null) { zoom.current = index; paintRef.current(); }
  function step(direction: number) {
    const next = (selected.current + direction + models.length) % models.length;
    magnify(null);
    const target = -next * 360 / models.length;
    angle.current += ((target - angle.current + 540) % 360 + 360) % 360 - 180;
    resumeAt.current = performance.now() + 5000;
    paintRef.current();
  }
  if (!model) return null;
  const presentation = textModelPresentations[model.model];
  return <div className="model-wheel" role="region" aria-roledescription="carousel" aria-label="Flagship models">
    <div className="model-wheel-stage" onKeyDown={event => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1); }
    }} onPointerDown={event => {
      if (event.pointerType === 'mouse') return;
      const card = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-wheel-index]');
      if (card) magnify(Number(card.dataset.wheelIndex));
      held.current = true;
      drag.current = { id: event.pointerId, x: event.clientX, angle: angle.current, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const start = drag.current;
      if (!start || start.id !== event.pointerId || Math.abs(event.clientX - start.x) < 10 && !start.moved) return;
      start.moved = true;
      angle.current = start.angle + (event.clientX - start.x) * .45;
      zoom.current = null;
      paintRef.current();
      zoom.current = selected.current;
      paintRef.current();
    }} onPointerUp={() => {
      held.current = false; drag.current = null;
      resumeAt.current = performance.now() + 4000;
      // Releasing the gesture restores the wheel and delays automatic rotation.
      magnify(null);
    }} onPointerCancel={() => { held.current = false; drag.current = null; magnify(null); }}>
      <div className="model-wheel-orbit" aria-hidden="true" />
      {models.map((item, index) => <button key={item.model} type="button"
        ref={element => { cards.current[index] = element; }} data-wheel-index={index}
        className={`model-wheel-card model-wheel-card-${index}`}
        aria-label={`Magnify ${item.model}`} aria-pressed={active === index}
        onPointerEnter={event => { if (event.pointerType === 'mouse') magnify(index); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') magnify(null); }}
        onFocus={() => magnify(index)} onBlur={() => magnify(null)}
        onClick={() => magnify(index)}>
        <img src={`${import.meta.env.BASE_URL}${textModelPresentations[item.model].image.replace(/^\//, '')}`} alt="" draggable={false} />
        <span>{item.model}</span>
      </button>)}
    </div>
    <div className="model-wheel-bottom">
      <div className="model-wheel-details">
        <h3>{model.model}{model.promotion && <DiscountBadge promotion={model.promotion} compact />}</h3>
        <p>{presentation.capability}</p>
        <div className="model-wheel-price">
          <span><PromoPriceValue price={`$${model.inputUsd.toFixed(2)}`} originalPrice={`$${model.originalInputUsd.toFixed(2)}`} discounted={Boolean(model.promotion && model.promotion.inputDiscountPercent > 0)} /> input</span>
          <span><PromoPriceValue price={`$${model.outputUsd.toFixed(2)}`} originalPrice={`$${model.originalOutputUsd.toFixed(2)}`} discounted={Boolean(model.promotion && model.promotion.outputDiscountPercent > 0)} /> output</span><small>/ 1M tokens</small>
        </div>
        <a className="models-text-link" href={withBasePath(`/models/${modelSlug(model.model)}`)} onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault(); onOpenModel(model.model);
        }}>Explore model <ArrowRight size={15} /></a>
      </div>
      <div className="model-wheel-controls">
        <button type="button" aria-label="Previous model" onClick={() => step(-1)}><ArrowLeft size={17} /></button>
        <div className="model-wheel-dots" role="group" aria-label="Choose a flagship model">{models.map((item, i) => <button type="button" key={item.model} aria-label={`Show ${item.model}`} aria-pressed={active === i} onClick={() => {
          magnify(null); angle.current = -i * 360 / models.length; resumeAt.current = performance.now() + 5000; paintRef.current();
        }} />)}</div>
        <button type="button" aria-label="Next model" onClick={() => step(1)}><ArrowRight size={17} /></button>
        {!reduced && <button type="button" aria-label={paused ? 'Play model rotation' : 'Pause model rotation'} onClick={() => setPaused(value => !value)}>{paused ? <Play size={15} /> : <Pause size={15} />}</button>}
      </div>
    </div>
  </div>;
}
