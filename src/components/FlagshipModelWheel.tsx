import { ArrowLeft, ArrowRight } from "lucide-react";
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
  const [dragging, setDragging] = useState(false);
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const angle = useRef(0);
  const zoom = useRef<number | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; bearing: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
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
      const stage = card.parentElement;
      const width = stage?.clientWidth ?? 640;
      const height = stage?.clientHeight ?? 640;
      const radius = Math.min(width, height) * .30;
      const scale = enlarged ? 1.65 : 1;
      const halfWidth = card.offsetWidth * scale / 2;
      const halfHeight = card.offsetHeight * scale / 2;
      const x = width / 2 + Math.sin(theta) * radius;
      const y = height / 2 - Math.cos(theta) * radius;
      card.style.left = `${enlarged ? Math.max(halfWidth + 8, Math.min(width - halfWidth - 8, x)) : x}px`;
      card.style.top = `${enlarged ? Math.max(halfHeight + 8, Math.min(height - halfHeight - 8, y)) : y}px`;
      card.style.transform = `translate(-50%, -50%) scale(${scale})`;
      card.style.zIndex = enlarged ? '20' : '1';
      card.style.opacity = '1';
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

  function magnify(index: number | null) { zoom.current = index; paintRef.current(); }
  function step(direction: number) {
    const next = (selected.current + direction + models.length) % models.length;
    magnify(null);
    const target = -next * 360 / models.length;
    angle.current += ((target - angle.current + 540) % 360 + 360) % 360 - 180;
    paintRef.current();
  }
  if (!model) return null;
  const presentation = textModelPresentations[model.model];
  return <div className="model-wheel" role="region" aria-roledescription="carousel" aria-label="Flagship models">
    <div className="model-wheel-stage" data-dragging={dragging} onKeyDown={event => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1); }
    }} onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const bearing = Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
      const card = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-wheel-index]');
      magnify(card ? Number(card.dataset.wheelIndex) : null);
      suppressClick.current = false;
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, bearing, moved: false };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const start = drag.current;
      if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8 && !start.moved) return;
      start.moved = true;
      const rect = event.currentTarget.getBoundingClientRect();
      const bearing = Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
      // Unwrap the angular movement so crossing twelve o'clock never jumps.
      const delta = Math.atan2(Math.sin(bearing - start.bearing), Math.cos(bearing - start.bearing));
      angle.current = (angle.current + delta * 180 / Math.PI) % 360;
      start.bearing = bearing;
      zoom.current = null;
      paintRef.current();
      zoom.current = selected.current;
      paintRef.current();
    }} onPointerUp={event => {
      const gesture = drag.current;
      if (!gesture || gesture.id !== event.pointerId) return;
      suppressClick.current = gesture.moved;
      drag.current = null; setDragging(false);
      if (gesture.moved) magnify(null);
      event.currentTarget.releasePointerCapture(event.pointerId);
    }} onPointerCancel={() => { drag.current = null; setDragging(false); magnify(null); }}
      onLostPointerCapture={() => { if (drag.current) { drag.current = null; setDragging(false); magnify(null); } }}>

      <svg className="model-wheel-orbit" viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="98" />
        {Array.from({ length: 12 }, (_, hour) => {
          const theta = hour * Math.PI / 6;
          return <line key={hour} x1={100 + Math.sin(theta) * 91} y1={100 - Math.cos(theta) * 91} x2={100 + Math.sin(theta) * 98} y2={100 - Math.cos(theta) * 98} />;
        })}
      </svg>
      {models.map((item, index) => <button key={item.model} type="button"
        ref={element => { cards.current[index] = element; }} data-wheel-index={index}
        className={`model-wheel-card model-wheel-card-${index}`}
        aria-label={`Magnify ${item.model}`} aria-pressed={active === index}
        onPointerEnter={event => { if (event.pointerType === 'mouse') magnify(index); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse' && !drag.current) magnify(null); }}
        onFocus={() => magnify(index)} onBlur={() => magnify(null)}
        onClick={() => { if (!suppressClick.current) magnify(index); }}>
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
          magnify(null); angle.current = -i * 360 / models.length; paintRef.current();
        }} />)}</div>
        <button type="button" aria-label="Next model" onClick={() => step(1)}><ArrowRight size={17} /></button>
      </div>
    </div>
  </div>;
}
