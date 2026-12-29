import React, { useState, useRef } from 'react';
import { Move, Users, Check } from 'lucide-react';
import { formatMoney, formatElapsed } from '../lib/format.js';

const SNAP = 20;
const snap = (v) => Math.max(0, Math.round(v / SNAP) * SNAP);

function defaultPosition(idx) {
  const col = idx % 4;
  const row = Math.floor(idx / 4);
  return { x: 20 + col * 160, y: 20 + row * 120 };
}

export default function FloorPlanCanvas({
  tables,
  selectedTableId,
  onSelect,
  editMode,
  onSavePosition,
  currencySymbol = '₹',
}) {
  const canvasRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [positions, setPositions] = useState({});

  const getPos = (t, idx) => {
    if (positions[t.id]) return positions[t.id];
    if (Number(t.pos_x) > 0 || Number(t.pos_y) > 0) return { x: Number(t.pos_x), y: Number(t.pos_y) };
    return defaultPosition(idx);
  };

  const handlePointerDown = (e, table, idx) => {
    if (!editMode) {
      onSelect(table.id);
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const cur = getPos(table, idx);
    setDragging({
      id: table.id,
      startX: e.clientX,
      startY: e.clientY,
      originX: cur.x,
      originY: cur.y,
    });
  };

  const handlePointerMove = (e) => {
    if (!dragging || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nextX = snap(Math.min(rect.width - 136, dragging.originX + (e.clientX - dragging.startX)));
    const nextY = snap(Math.min(rect.height - 96, dragging.originY + (e.clientY - dragging.startY)));
    setPositions((prev) => ({ ...prev, [dragging.id]: { x: nextX, y: nextY } }));
  };

  const handlePointerUp = async () => {
    if (!dragging) return;
    const id = dragging.id;
    const pos = positions[id] || { x: dragging.originX, y: dragging.originY };
    setDragging(null);
    await onSavePosition(id, pos.x, pos.y);
  };

  return (
    <div
      ref={canvasRef}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative h-[520px] w-full overflow-auto rounded-xl border border-[#d0cec6] bg-[#f5f4f0]"
      style={{
        backgroundImage: editMode
          ? 'radial-gradient(#c7c2b6 1px, transparent 1px)'
          : 'radial-gradient(#e5e3dc 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="pointer-events-none sticky left-0 top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e5e3dc] bg-white/95 px-2.5 py-1 text-xs font-medium text-zinc-700 shadow-xs">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Available</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Occupied</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#d9480f]" /> Billing</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Reserved</span>
        </div>
        {editMode && (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-[#ffd8c4] bg-[#fff4ee] px-2.5 py-1 text-xs font-medium text-[#b83c0c]">
            <Move className="h-3.5 w-3.5" /> Drag tables to arrange (saves on drop)
          </div>
        )}
      </div>

      {tables.map((t, idx) => {
        const pos = getPos(t, idx);
        const selected = t.id === selectedTableId;
        const statusStyle =
          t.status === 'billing'
            ? 'border-[#d9480f] bg-[#fff4ee]'
            : t.status === 'occupied'
              ? 'border-amber-500 bg-amber-50'
              : t.status === 'reserved'
                ? 'border-blue-400 bg-blue-50'
                : 'border-emerald-600 bg-white';

        return (
          <div
            key={t.id}
            role="button"
            tabIndex={0}
            onPointerDown={(e) => handlePointerDown(e, t, idx)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelect(t.id);
            }}
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              width: t.capacity >= 6 ? '152px' : '132px',
              touchAction: editMode ? 'none' : 'auto',
            }}
            className={`absolute select-none rounded-xl border-2 p-2.5 shadow-sm transition-shadow ${statusStyle} ${
              editMode ? 'cursor-grab active:cursor-grabbing active:shadow-lg' : 'cursor-pointer hover:shadow-md'
            } ${selected ? 'ring-2 ring-[#d9480f] ring-offset-2' : ''}`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono-num text-sm font-bold text-zinc-950">{t.code}</span>
              <span className="inline-flex items-center gap-0.5 text-xs text-zinc-600">
                <Users className="h-3 w-3" /> {t.capacity}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-zinc-700">{t.name}</p>
            <div className="mt-1.5 flex items-center justify-between text-xs font-semibold">
              {t.activeBill ? (
                <>
                  <span className="font-mono-num text-[#d9480f]">{formatMoney(t.activeBill.total_amount, currencySymbol)}</span>
                  {t.seated_at && <span className="font-mono-num font-normal text-zinc-600">{formatElapsed(t.seated_at)}</span>}
                </>
              ) : t.status === 'reserved' ? (
                <span className="text-blue-700">{t.reserved_at || 'Reserved'}</span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-emerald-700">
                  <Check className="h-3 w-3" /> Free
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
