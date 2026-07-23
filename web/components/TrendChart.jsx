import { useState } from "react";

const CHART = { w: 720, h: 230, top: 14, right: 12, bottom: 28, left: 38 };
const TICK_COUNT = 4;

function niceMax(value) {
  return Math.max(TICK_COUNT, Math.ceil(value / TICK_COUNT) * TICK_COUNT);
}

function barPath(x, yTop, w, h, r) {
  if (h <= 0) return "";
  const rr = Math.min(r, w / 2, h);
  return `M${x},${yTop + h} V${yTop + rr} Q${x},${yTop} ${x + rr},${yTop} H${
    x + w - rr
  } Q${x + w},${yTop} ${x + w},${yTop + rr} V${yTop + h} Z`;
}

/**
 * Lightweight grouped bar chart (no chart library dependency).
 *
 * @param {Array<{label: string} & Record<string, number>>} data - one entry per bucket
 * @param {Array<{key: string, label: string, color: string}>} series
 * @param {string} ariaLabel
 */
export function TrendChart({ data, series, ariaLabel }) {
  const [hovered, setHovered] = useState(null);

  const plotW = CHART.w - CHART.left - CHART.right;
  const plotH = CHART.h - CHART.top - CHART.bottom;
  const yMax = niceMax(
    Math.max(0, ...data.flatMap((d) => series.map((s) => d[s.key] ?? 0)))
  );
  const total = data.reduce(
    (sum, d) => sum + series.reduce((acc, s) => acc + (d[s.key] ?? 0), 0),
    0
  );

  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.max(4, Math.min(14, (groupW - 8) / series.length));
  const groupInnerW = barW * series.length + 2 * (series.length - 1);

  const ticks = Array.from({ length: TICK_COUNT + 1 }, (_, i) =>
    Math.round((yMax / TICK_COUNT) * i)
  );

  const hoveredEntry = hovered != null ? data[hovered] : null;
  const tooltipLeftPct =
    hovered != null
      ? ((CHART.left + hovered * groupW + groupW / 2) / CHART.w) * 100
      : 0;

  return (
    <div style={{ position: "relative" }}>
      <div
        style={{
          display: "flex",
          gap: "16px",
          justifyContent: "flex-end",
          marginBottom: "4px",
        }}
      >
        {series.map((s) => (
          <span
            key={s.key}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              color: "#52514e",
            }}
          >
            <span
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "3px",
                background: s.color,
              }}
            />
            {s.label}
          </span>
        ))}
      </div>

      <svg
        viewBox={`0 0 ${CHART.w} ${CHART.h}`}
        style={{ width: "100%", display: "block" }}
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHovered(null)}
      >
        {ticks.map((t) => {
          const y = CHART.top + plotH - (t / yMax) * plotH;
          return (
            <g key={t}>
              <line
                x1={CHART.left}
                x2={CHART.left + plotW}
                y1={y}
                y2={y}
                stroke={t === 0 ? "#c3c2b7" : "#e7e6e0"}
                strokeWidth="1"
              />
              <text
                x={CHART.left - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#898781"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {t}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const groupX = CHART.left + i * groupW;
          const startX = groupX + (groupW - groupInnerW) / 2;
          return (
            <g key={d.label}>
              {hovered === i && (
                <rect
                  x={groupX}
                  y={CHART.top}
                  width={groupW}
                  height={plotH}
                  fill="rgba(11,11,11,0.05)"
                  rx="4"
                />
              )}
              {series.map((s, si) => {
                const value = d[s.key] ?? 0;
                const h = (value / yMax) * plotH;
                return (
                  <path
                    key={s.key}
                    d={barPath(
                      startX + si * (barW + 2),
                      CHART.top + plotH - h,
                      barW,
                      h,
                      3
                    )}
                    fill={s.color}
                  />
                );
              })}
              {i % 2 === 0 && (
                <text
                  x={groupX + groupW / 2}
                  y={CHART.h - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#898781"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  {d.label}
                </text>
              )}
              <rect
                x={groupX}
                y={CHART.top}
                width={groupW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHovered(i)}
              />
            </g>
          );
        })}

        {total === 0 && (
          <text
            x={CHART.left + plotW / 2}
            y={CHART.top + plotH / 2}
            textAnchor="middle"
            fontSize="12"
            fill="#898781"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            No activity yet in this period
          </text>
        )}
      </svg>

      {hoveredEntry && (
        <div
          style={{
            position: "absolute",
            left: `${tooltipLeftPct}%`,
            top: "24px",
            transform: "translateX(-50%)",
            background: "#ffffff",
            border: "1px solid rgba(11,11,11,0.10)",
            borderRadius: "8px",
            boxShadow: "0 4px 12px rgba(11,11,11,0.12)",
            padding: "8px 10px",
            pointerEvents: "none",
            fontSize: "12px",
            color: "#0b0b0b",
            whiteSpace: "nowrap",
            zIndex: 10,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: "4px" }}>
            {hoveredEntry.label}
          </div>
          {series.map((s) => (
            <div
              key={s.key}
              style={{ display: "flex", alignItems: "center", gap: "6px" }}
            >
              <span
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "2px",
                  background: s.color,
                }}
              />
              <span style={{ color: "#52514e" }}>{s.label}</span>
              <span style={{ marginLeft: "auto", fontWeight: 600, paddingLeft: "12px" }}>
                {hoveredEntry[s.key] ?? 0}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
