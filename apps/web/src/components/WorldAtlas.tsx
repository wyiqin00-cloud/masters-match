"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import worldAtlas from "world-atlas/countries-50m.json";
import { AnimatePresence, motion } from "framer-motion";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ArrowRight,
  Search,
  Building2,
  X,
  Plane,
} from "lucide-react";
import {
  CITIES,
  COUNTRY_META,
  ISO_TO_COUNTRY,
  ORIGIN_GUANGZHOU,
  REGION_VIEWS,
  SCHOOL_CITY,
  type AtlasSchoolItem,
  type CityMeta,
} from "@/lib/geo";
import { cn } from "@/lib/utils";

const MAP_W = 1000;
const MAP_H = 490;
const RATIO = MAP_H / MAP_W;
/** Deepest zoom. Past ~10× the 50m country outlines are just big flat blobs, so stop there. */
const MAX_SCALE = 10;
/** Past this zoom the country pins fade out and city dots take over. */
const PIN_FADE_SCALE = 2.2;
const PIN_FADE_SPAN = 0.5;
const CITY_MIN_SCALE = 1.8;
const CITY_LABEL_SCALE = 3;
/** Half the width of the school drawer: focusing a country keeps it centred in the map that is left. */
const DRAWER_SHIFT = 172;

interface Cam {
  x: number;
  y: number;
  w: number;
}
const HOME: Cam = { x: 0, y: 0, w: MAP_W };

interface Shape {
  iso: string;
  d: string;
}

interface CityDot {
  key: string;
  meta: CityMeta;
  count: number;
  pt: [number, number];
  r: number;
  label: string | null;
}

function clampCam(c: Cam): Cam {
  const w = Math.min(MAP_W, Math.max(MAP_W / MAX_SCALE, c.w));
  const h = w * RATIO;
  return {
    w,
    x: Math.min(Math.max(0, c.x), MAP_W - w),
    y: Math.min(Math.max(0, c.y), MAP_H - h),
  };
}

/** Where the map is actually drawn inside its box (the SVG letterboxes to keep its aspect). */
function mapMetrics(rect: { width: number; height: number; left: number; top: number }) {
  const w = Math.min(rect.width, rect.height / RATIO);
  return {
    w,
    left: rect.left + (rect.width - w) / 2,
    top: rect.top + (rect.height - w * RATIO) / 2,
  };
}

function pinRadius(count: number): number {
  return Math.min(16, 3.2 + Math.sqrt(count) * 1.75);
}

function textWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\u2E80-\uFFFF]/.test(ch) ? 11.5 : 6.5;
  return w;
}

interface CountryLayerProps {
  shapes: Shape[];
  hasSchools: Set<string>;
  inPool: Set<string>;
  isFiltered: boolean;
  selected: string | null;
  hovered: string | null;
  onHover: (name: string | null) => void;
}

/** The ~240 country polygons never change with zoom, so they are memoised out of the camera re-renders. */
const CountryLayer = React.memo(function CountryLayer({
  shapes,
  hasSchools,
  inPool,
  isFiltered,
  selected,
  hovered,
  onHover,
}: CountryLayerProps) {
  return (
    <g>
      {shapes.map((s, i) => {
        const name = ISO_TO_COUNTRY[s.iso];
        const active = Boolean(name && hasSchools.has(name));
        return (
          <path
            // A few ISO codes are shared by two features (e.g. 036), so the index keeps keys unique
            key={`${s.iso}-${i}`}
            d={s.d}
            data-country={active && name ? name : undefined}
            onMouseEnter={() => {
              if (active && name) onHover(name);
            }}
            onMouseLeave={() => onHover(null)}
            fill={
              name && name === selected
                ? "#134957"
                : name && name === hovered
                  ? "#256675"
                  : isFiltered
                    ? inPool.has(name ?? "")
                      ? "#E9B4AC"
                      : "#EAE2D3"
                    : active
                      ? "#C3D9DC"
                      : "#E8DCC5"
            }
            stroke="#F4ECDD"
            strokeWidth={0.7}
            vectorEffect="non-scaling-stroke"
            className={cn("transition-colors duration-200", active && "cursor-pointer")}
          />
        );
      })}
    </g>
  );
});

interface WorldAtlasProps {
  schools: AtlasSchoolItem[];
  compact?: boolean;
  /** Optional sandbox-filtered counts by country name (highlights remaining pool) */
  highlightCounts?: Record<string, number>;
}

export function WorldAtlas({ schools, compact = false, highlightCounts }: WorldAtlasProps) {
  const isFiltered = Boolean(highlightCounts && Object.keys(highlightCounts).length > 0);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null);
  const [hoveredCity, setHoveredCity] = useState<string | null>(null);
  const [regionPreset, setRegionPreset] = useState<string>("全球");
  const [schoolQuery, setSchoolQuery] = useState("");
  const [view, setView] = useState<Cam>(HOME);
  const [renderW, setRenderW] = useState(0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const camRef = useRef<Cam>(HOME);
  const targetRef = useRef<Cam>(HOME);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const dragRef = useRef<{ x: number; y: number; cam: Cam; moved: boolean } | null>(null);

  // Base projection & SVG paths computed once offline (zero external tiles!)
  const { shapes, proj } = useMemo(() => {
    const topo = worldAtlas as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    const geo = feature(topo, topo.objects.countries);
    const projection = geoNaturalEarth1()
      .scale(186)
      .translate([MAP_W / 2 - 12, MAP_H / 2 + 28]);
    const generator = geoPath(projection);
    return {
      shapes: geo.features
        .filter((f) => String(f.id) !== "010") // exclude Antarctica
        .map((f) => ({ iso: String(f.id ?? ""), d: generator(f) ?? "" })),
      proj: projection,
    };
  }, []);

  // Measure the box so pins and labels stay pixel-sized at every zoom
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setRenderW(rect.width > 0 ? Math.min(rect.width, rect.height / RATIO) : 0);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rw = renderW || MAP_W;
  const scale = MAP_W / view.w;
  /** Map units per CSS pixel. */
  const upp = view.w / rw;

  const paint = useCallback(() => {
    const c = camRef.current;
    svgRef.current?.setAttribute("viewBox", `${c.x} ${c.y} ${c.w} ${c.w * RATIO}`);
    setView((v) =>
      Math.abs(v.x - c.x) < 0.4 && Math.abs(v.y - c.y) < 0.4 && Math.abs(v.w - c.w) < c.w * 0.003
        ? v
        : { x: c.x, y: c.y, w: c.w }
    );
  }, []);

  const tick = useCallback(() => {
    const cur = camRef.current;
    const tgt = targetRef.current;
    const now = performance.now();
    const a = 1 - Math.exp(-Math.min(0.05, (now - lastTickRef.current) / 1000) * 17);
    lastTickRef.current = now;
    cur.x += (tgt.x - cur.x) * a;
    cur.y += (tgt.y - cur.y) * a;
    cur.w += (tgt.w - cur.w) * a;
    if (Math.abs(cur.x - tgt.x) + Math.abs(cur.y - tgt.y) + Math.abs(cur.w - tgt.w) * 2 < 0.03) {
      camRef.current = { ...tgt };
      rafRef.current = null;
    } else {
      rafRef.current = requestAnimationFrame(tick);
    }
    paint();
  }, [paint]);

  const animateTo = useCallback(
    (target: Cam) => {
      targetRef.current = clampCam(target);
      if (rafRef.current === null) {
        lastTickRef.current = performance.now();
        rafRef.current = requestAnimationFrame(tick);
      }
    },
    [tick]
  );

  const jumpTo = useCallback(
    (target: Cam) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const c = clampCam(target);
      camRef.current = { ...c };
      targetRef.current = c;
      paint();
    },
    [paint]
  );

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const el = svgRef.current;
      if (!el) return;
      const m = mapMetrics(el.getBoundingClientRect());
      const cur = targetRef.current;
      const w = Math.min(MAP_W, Math.max(MAP_W / MAX_SCALE, cur.w * factor));
      if (w === cur.w) return;
      const relX = (clientX - m.left) / m.w;
      const relY = (clientY - m.top) / m.w;
      const mx = cur.x + relX * cur.w;
      const my = cur.y + relY * cur.w;
      animateTo({ w, x: mx - relX * w, y: my - relY * w });
    },
    [animateTo]
  );

  // Wheel / trackpad zoom. Needs a non-passive listener so the page itself does not scroll.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomAt(e.clientX, e.clientY, Math.exp(dy * 0.0016));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragRef.current = { x: e.clientX, y: e.clientY, cam: { ...camRef.current }, moved: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone: the press is still tracked, it just cannot drag outside the map.
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (e.buttons === 0) {
      // The release was lost somewhere (focus switch, synthetic event): drop the stale press.
      dragRef.current = null;
      return;
    }
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.moved = true;
    }
    const m = mapMetrics(e.currentTarget.getBoundingClientRect());
    const unitsPerPixel = d.cam.w / m.w;
    jumpTo({
      ...d.cam,
      x: d.cam.x - (e.clientX - d.x) * unitsPerPixel,
      y: d.cam.y - (e.clientY - d.y) * unitsPerPixel,
    });
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.moved) return;
    // A press-release without dragging is a click. The pointer is still captured here, and browsers send
    // the DOM click to the captured <svg> rather than the shape under the pointer — so hit-test by hand,
    // looking through anything decorative (flight arc, labels) painted on top of the countries.
    const hit = document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest("[data-country], [data-city]"))
      .find((el) => el !== null && el !== undefined);
    const cityKey = hit?.getAttribute("data-city");
    if (cityKey) {
      const country = cityGroups.find((g) => g.key === cityKey)?.meta.country;
      if (country) {
        setSelectedCountry(country);
        setSelectedCity(cityKey);
        setSchoolQuery("");
      }
      return;
    }
    const country = hit?.getAttribute("data-country");
    if (country) openCountry(country);
  };

  const onPointerCancel = () => {
    dragRef.current = null;
  };

  // Group schools by country (most verified first)
  const schoolsByCountry = useMemo(() => {
    const map: Record<string, AtlasSchoolItem[]> = {};
    for (const s of schools) {
      if (!map[s.country]) map[s.country] = [];
      map[s.country].push(s);
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => b.verifiedCount - a.verifiedCount || b.programCount - a.programCount);
    }
    return map;
  }, [schools]);

  const activeCountries = useMemo(
    () =>
      Object.entries(schoolsByCountry)
        .map(([name, list]) => ({
          name,
          meta: COUNTRY_META[name],
          schoolCount: list.length,
          programCount: list.reduce((acc, s) => acc + s.programCount, 0),
          pool: isFiltered ? highlightCounts?.[name] ?? 0 : 0,
        }))
        .filter((c) => Boolean(c.meta))
        .sort((a, b) => b.schoolCount - a.schoolCount),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schoolsByCountry, isFiltered, highlightCounts]
  );

  const hasSchools = useMemo(() => new Set(Object.keys(schoolsByCountry)), [schoolsByCountry]);
  const inPool = useMemo(
    () =>
      new Set(
        Object.keys(highlightCounts ?? {}).filter((k) => (highlightCounts?.[k] ?? 0) > 0)
      ),
    [highlightCounts]
  );

  const cityGroups = useMemo(() => {
    const map = new Map<string, { key: string; meta: CityMeta; schools: AtlasSchoolItem[] }>();
    for (const s of schools) {
      const key = SCHOOL_CITY[s.id];
      const meta = key ? CITIES[key] : undefined;
      if (!key || !meta) continue;
      const group = map.get(key) ?? { key, meta, schools: [] };
      group.schools.push(s);
      map.set(key, group);
    }
    return Array.from(map.values());
  }, [schools]);

  const handleCountryHover = useCallback((name: string | null) => setHoveredCountry(name), []);
  /** Bottom strip chips toggle: tapping the active country's chip closes it again. */
  const focusCountry = useCallback((name: string) => {
    setSelectedCountry((prev) => (prev === name ? null : name));
    setSelectedCity(null);
    setSchoolQuery("");
  }, []);
  /** Clicking the map always opens (never toggles), so a double-click zoom does not open-and-close it. */
  const openCountry = useCallback((name: string) => {
    setSelectedCountry(name);
    setSelectedCity(null);
    setSchoolQuery("");
  }, []);

  // Also flies the camera home: the effect below only fires when the country / preset actually changes,
  // so a map that was zoomed by wheel would otherwise ignore the reset button.
  const resetView = () => {
    setSelectedCountry(null);
    setSelectedCity(null);
    setRegionPreset("全球");
    setSchoolQuery("");
    animateTo(HOME);
  };

  const camFor = (center: [number, number], zoom: number): Cam => {
    const w = MAP_W / zoom;
    const pt = proj(center) ?? [MAP_W / 2, MAP_H / 2];
    const shift = selectedCountry && rw >= 640 ? DRAWER_SHIFT * (w / rw) : 0;
    return { w, x: pt[0] - w / 2 - shift, y: pt[1] - (w * RATIO) / 2 };
  };

  // Choosing a country or a region preset flies the camera there
  useEffect(() => {
    if (selectedCountry && COUNTRY_META[selectedCountry]) {
      const m = COUNTRY_META[selectedCountry];
      animateTo(camFor(m.zoomCenter, m.zoomScale));
    } else {
      const rv = REGION_VIEWS.find((r) => r.id === regionPreset) ?? REGION_VIEWS[0];
      animateTo(camFor(rv.center, rv.scale));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCountry, regionPreset]);

  const zoomBy = (factor: number) => {
    const cur = targetRef.current;
    const cx = cur.x + cur.w / 2;
    const cy = cur.y + (cur.w * RATIO) / 2;
    const w = cur.w * factor;
    animateTo({ w, x: cx - w / 2, y: cy - (w * RATIO) / 2 });
  };

  // Schools in the drawer before its search box: the whole country, or one city when a dot was clicked.
  const scopedSchools = useMemo(() => {
    if (!selectedCountry) return [];
    const list = schoolsByCountry[selectedCountry] ?? [];
    if (!selectedCity) return list;
    const inCity = list.filter((s) => SCHOOL_CITY[s.id] === selectedCity);
    return inCity.length > 0 ? inCity : list;
  }, [selectedCountry, selectedCity, schoolsByCountry]);

  const selectedList = useMemo(() => {
    const q = schoolQuery.trim().toLowerCase();
    if (!q) return scopedSchools;
    return scopedSchools.filter(
      (s) => s.nameZh.toLowerCase().includes(q) || s.nameEn.toLowerCase().includes(q)
    );
  }, [scopedSchools, schoolQuery]);

  const originPt = proj(ORIGIN_GUANGZHOU) ?? [780, 240];
  const hoveredCityGroup = hoveredCity
    ? cityGroups.find((g) => g.key === hoveredCity)
    : undefined;
  const arcTargetName = hoveredCityGroup
    ? hoveredCityGroup.meta.country
    : hoveredCountry || selectedCountry;
  const arcMeta = arcTargetName ? COUNTRY_META[arcTargetName] : null;
  const arcEndPt =
    arcMeta && arcTargetName !== "中国大陆" && arcTargetName !== "中国香港"
      ? proj(arcMeta.coords)
      : null;

  // Curved quadratic Bezier flight arc from Guangzhou to target country
  const arcPath = useMemo(() => {
    if (!arcEndPt) return null;
    const dx = arcEndPt[0] - originPt[0];
    const dy = arcEndPt[1] - originPt[1];
    const dist = Math.hypot(dx, dy);
    const cx = (originPt[0] + arcEndPt[0]) / 2;
    const cy = (originPt[1] + arcEndPt[1]) / 2 - Math.min(115, dist * 0.28);
    return `M ${originPt[0]},${originPt[1]} Q ${cx},${cy} ${arcEndPt[0]},${arcEndPt[1]}`;
  }, [originPt, arcEndPt]);

  const pinOpacity = Math.max(0, Math.min(1, 1 - (scale - PIN_FADE_SCALE) / PIN_FADE_SPAN));
  const pinsVisible = pinOpacity > 0.01;
  const drawerShift = selectedCountry && rw >= 640 ? DRAWER_SHIFT : 0;

  // City dots only exist once the map is zoomed in; labels are placed greedily so they never overlap
  const cityDots: CityDot[] = [];
  if (scale >= CITY_MIN_SCALE) {
    const placed: [number, number, number, number][] = [];
    const visible = cityGroups
      .map((g) => {
        const pt = proj(g.meta.coords);
        return pt ? { g, pt } : null;
      })
      .filter((x): x is { g: (typeof cityGroups)[number]; pt: [number, number] } => x !== null)
      .filter(({ g }) => !isFiltered || (highlightCounts?.[g.meta.country] ?? 0) > 0)
      .sort((a, b) => b.g.schools.length - a.g.schools.length);
    for (const { g, pt } of visible) {
      const px = (pt[0] - view.x) / upp;
      const py = (pt[1] - view.y) / upp;
      if (px < -60 || py < -60 || px > rw + 60 || py > rw * RATIO + 60) continue;
      const count = g.schools.length;
      const r = 3 + Math.sqrt(count) * 1.2;
      const text = count > 1 ? `${g.meta.name} · ${count}` : g.meta.name;
      let label: string | null = null;
      if (scale >= CITY_LABEL_SCALE || hoveredCity === g.key) {
        const box: [number, number, number, number] = [
          px + r + 5,
          py - 8.5,
          px + r + 9 + textWidth(text),
          py + 8.5,
        ];
        const blocked = placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
        if (!blocked) {
          label = text;
          placed.push(box);
        }
      }
      cityDots.push({ key: g.key, meta: g.meta, count, pt, r, label });
    }
  }

  const hoverInfo = hoveredCityGroup
    ? {
        title: hoveredCityGroup.meta.name,
        sub: `${hoveredCityGroup.schools.length} 所院校 · ${hoveredCityGroup.schools.reduce((acc, s) => acc + s.programCount, 0)} 项`,
      }
    : hoveredCountry && hoveredCountry !== selectedCountry
      ? (() => {
          const list = schoolsByCountry[hoveredCountry] ?? [];
          return {
            title: hoveredCountry,
            sub: isFiltered
              ? `沙盘内 ${highlightCounts?.[hoveredCountry] ?? 0} 项`
              : `${list.length} 所院校 · ${list.reduce((acc, s) => acc + s.programCount, 0)} 项`,
          };
        })()
      : null;

  return (
    <div
      ref={wrapRef}
      className={cn(
        "relative w-full overflow-hidden rounded-[20px] border border-rule shadow-paper bg-gradient-to-br from-[#EAF2F3] via-[#F4ECDD] to-[#EFE2CA] select-none",
        compact ? "h-[460px] sm:h-[510px]" : "h-full min-h-[520px]"
      )}
    >
      {/* Top-Left Region Quick-Focus Pills */}
      <div className="absolute top-3.5 left-3.5 z-20 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-150px)]">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-[18px] sm:rounded-full bg-white/85 backdrop-blur-xl border border-white shadow-paper">
          {REGION_VIEWS.map((rv) => {
            const active = !selectedCountry && regionPreset === rv.id;
            return (
              <button
                key={rv.id}
                onClick={() => {
                  setSelectedCountry(null);
                  setSelectedCity(null);
                  setRegionPreset(rv.id);
                }}
                className={cn(
                  "px-3 py-1 rounded-full text-[12px] font-medium transition-all",
                  active
                    ? "bg-oxford text-paper-light shadow-sm"
                    : "text-ink-secondary hover:text-ink hover:bg-paper-well"
                )}
              >
                {rv.label}
              </button>
            );
          })}
        </div>
        {selectedCountry && (
          <button
            onClick={resetView}
            className="hidden sm:flex h-8 px-3 rounded-full bg-oxford text-white text-[12px] font-medium items-center gap-1.5 shadow-paper hover:bg-oxford-hover transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>返回全球</span>
          </button>
        )}
      </div>

      {/* Top-Right Zoom Controls (bottom-right on <640px so the region pills never collide) */}
      <div
        className={cn(
          "absolute z-20 flex items-center gap-1 p-1 rounded-full bg-white/85 backdrop-blur-xl border border-white shadow-paper",
          selectedCountry ? "bottom-14 right-3.5 sm:bottom-auto sm:top-3.5 sm:right-[364px]" : "bottom-14 right-3.5 sm:bottom-auto sm:top-3.5"
        )}
      >
        <button
          onClick={() => zoomBy(1 / 1.45)}
          className="w-7 h-7 rounded-full flex items-center justify-center text-ink-secondary hover:bg-paper-well hover:text-ink"
          title="放大"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => zoomBy(1.45)}
          className="w-7 h-7 rounded-full flex items-center justify-center text-ink-secondary hover:bg-paper-well hover:text-ink"
          title="缩小"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={resetView}
          className="w-7 h-7 rounded-full flex items-center justify-center text-ink-secondary hover:bg-paper-well hover:text-ink"
          title="重置视角"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="pointer-events-none absolute top-[52px] right-3.5 z-20 hidden sm:block text-[11px] text-ink-muted bg-white/70 backdrop-blur-xl rounded-full px-2.5 py-0.5">
        滚轮缩放 · 拖拽平移 · 双击放大
      </div>

      {/* Interactive SVG Vector World Map */}
      <svg
        ref={svgRef}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDoubleClick={(e) => zoomAt(e.clientX, e.clientY, 1 / 1.9)}
      >
        {/* Subtle ocean latitude graticules */}
        {[120, 220, 320, 420].map((gy) => (
          <line
            key={gy}
            x1={0}
            x2={MAP_W}
            y1={gy}
            y2={gy}
            stroke="rgba(29,59,102,0.045)"
            strokeWidth={0.8}
              strokeDasharray="3 5"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
        ))}

        <CountryLayer
          shapes={shapes}
          hasSchools={hasSchools}
          inPool={inPool}
          isFiltered={isFiltered}
          selected={selectedCountry}
          hovered={hoveredCountry}
          onHover={handleCountryHover}
        />

        {/* Animated Flight Arc from Guangzhou (SYSU Lingnan) to destination */}
        {arcPath && (
          <motion.path
            key={arcTargetName}
            d={arcPath}
            fill="none"
            stroke="#C93B3B"
            strokeWidth={1.6}
            strokeDasharray="5 4"
            vectorEffect="non-scaling-stroke"
            style={{ pointerEvents: "none" }}
            initial={{ strokeDashoffset: 120, opacity: 0 }}
            animate={{ strokeDashoffset: 0, opacity: 0.85 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
        )}

        {/* City dots: one per city, sized by how many covered schools sit there */}
        {cityDots.map((c) => {
          const isHome = c.key === "guangzhou";
          const isHovered = hoveredCity === c.key;
          const fill = isFiltered ? "#C93B3B" : isHome ? "#A6732D" : "#134957";
          return (
            <g
              key={c.key}
              transform={`translate(${c.pt[0]},${c.pt[1]})`}
              className="cursor-pointer"
              data-city={c.key}
              onMouseEnter={() => setHoveredCity(c.key)}
              onMouseLeave={() => setHoveredCity(null)}
            >
              <circle r={16 * upp} fill="transparent" />
              <circle r={c.r * upp * 1.9} fill={fill} opacity={isHovered ? 0.26 : 0.14} />
              <circle
                r={c.r * upp * (isHovered ? 1.25 : 1)}
                fill={fill}
                stroke="#FCF9F2"
                strokeWidth={1.6}
                vectorEffect="non-scaling-stroke"
              />
              {c.label && (
                <text
                  x={(c.r + 6) * upp}
                  y={4 * upp}
                  fontSize={11 * upp}
                  fontWeight={600}
                  fill="#17323B"
                  paintOrder="stroke"
                  stroke="#F4ECDD"
                  strokeWidth={3 * upp}
                  strokeLinejoin="round"
                  style={{ pointerEvents: "none" }}
                >
                  {c.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Guangzhou Origin Marker */}
        {scale < CITY_MIN_SCALE && (
          <g transform={`translate(${originPt[0]}, ${originPt[1]})`} pointerEvents="none">
            <circle r={7 * upp} fill="#B27A2E" opacity={0.28} />
            <circle r={3.2 * upp} fill="#B27A2E" stroke="#FCF9F2" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
          </g>
        )}

        {/* Country Pins: one bubble per country while zoomed out */}
        {pinsVisible &&
          activeCountries.map((c) => {
            if (isFiltered && c.pool === 0) return null;
            const pt = proj(c.meta.coords);
            if (!pt) return null;
            const count = isFiltered ? c.pool : c.schoolCount;
            const active = selectedCountry === c.name || hoveredCountry === c.name;
            const rPx = pinRadius(count) * (active ? 1.18 : 1);
            const fill = isFiltered ? "#C93B3B" : "#134957";
            return (
              <g
                key={c.name}
                transform={`translate(${pt[0]}, ${pt[1]})`}
                opacity={pinOpacity}
                data-country={c.name}
                onMouseEnter={() => setHoveredCountry(c.name)}
                onMouseLeave={() => setHoveredCountry(null)}
                className="cursor-pointer"
              >
                <circle r={rPx * 1.7 * upp} fill={fill} opacity={active ? 0.26 : 0.14} />
                <circle
                  r={rPx * upp}
                  fill={fill}
                  stroke="#FCF9F2"
                  strokeWidth={1.4}
                  vectorEffect="non-scaling-stroke"
                />
                {rPx >= 7.5 && (
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FFFFFF"
                    fontSize={Math.max(8.5, rPx * 0.62) * upp}
                    fontWeight={700}
                    style={{ pointerEvents: "none" }}
                  >
                    {count}
                  </text>
                )}
              </g>
            );
          })}

        {/* Country name labels: crowded Europe only labels up once zoomed in */}
        {activeCountries.map((c) => {
          if (scale < c.meta.labelMinScale) return null;
          if (isFiltered && c.pool === 0) return null;
          const pt = proj(c.meta.coords);
          if (!pt) return null;
          const count = isFiltered ? c.pool : c.schoolCount;
          const underPin = pinsVisible ? pinRadius(count) + 11 : 4;
          return (
            <text
              key={`label-${c.name}`}
              x={pt[0]}
              y={pt[1] + underPin * upp}
              textAnchor="middle"
              fontSize={11.5 * upp}
              fontWeight={600}
              fill={selectedCountry === c.name ? "#FCF9F2" : "#17323B"}
              paintOrder="stroke"
              stroke={selectedCountry === c.name ? "#134957" : "#F4ECDD"}
              strokeWidth={3 * upp}
              strokeLinejoin="round"
              style={{ pointerEvents: "none" }}
            >
              {c.name}
            </text>
          );
        })}
      </svg>

      {/* Hover Tooltip Pill */}
      <AnimatePresence>
        {hoverInfo && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            style={{ marginLeft: -drawerShift }}
            className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-full bg-oxford text-white shadow-float flex items-center gap-2.5 text-[12.5px] font-medium whitespace-nowrap"
          >
            <Plane className="w-3.5 h-3.5 text-brass-border" />
            <span>{hoverInfo.title}</span>
            <span className="text-white/50">·</span>
            <span>{hoverInfo.sub}</span>
            <span className="text-white/70 text-[11px]">点击放大查看 →</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Country Quick-Jump Strip */}
      <div className="absolute bottom-3 left-3.5 right-3.5 z-20 flex items-center gap-1.5 overflow-x-auto pb-0.5 pointer-events-auto">
        {activeCountries.map((c) => {
          const active = selectedCountry === c.name;
          const cnt = isFiltered ? c.pool : c.schoolCount;
          if (isFiltered && cnt === 0) return null;
          return (
            <button
              key={c.name}
              onClick={() => focusCountry(c.name)}
              className={cn(
                "group shrink-0 px-3 py-1 rounded-full text-[11.5px] font-medium border backdrop-blur-xl transition-all flex items-center gap-1.5",
                active
                  ? "bg-brass text-white border-brass shadow-paper"
                  : isFiltered
                    ? "bg-vermilion-soft/90 text-vermilion border-vermilion-border hover:bg-vermilion hover:text-white"
                    : "bg-white/85 text-ink-secondary border-white hover:bg-white hover:text-oxford"
              )}
            >
              <span>{c.name}</span>
              <span
                className={cn(
                  "tabular-nums text-[10.5px] transition-colors",
                  active
                    ? "text-white/90"
                    : isFiltered
                      ? "text-vermilion group-hover:text-white/90"
                      : "text-ink-faint group-hover:text-oxford"
                )}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right Sliding Frosted Glass School Drawer (when zoomed into a country!) */}
      <AnimatePresence>
        {selectedCountry && (
          <motion.aside
            initial={{ x: "100%", opacity: 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.4 }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            // Near-opaque paper: the panel sits over the dark selected country, so blur alone is not enough.
            className="absolute top-3 right-3 bottom-12 w-[calc(100%-24px)] sm:w-[340px] z-30 rounded-[22px] bg-paper-light/95 backdrop-blur-2xl border border-white shadow-float flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-rule flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-brass">
                  <Plane className="w-3 h-3" />
                  <span>{COUNTRY_META[selectedCountry]?.en ?? selectedCountry}</span>
                </div>
                <h3 className="font-display text-[20px] font-bold text-ink leading-tight mt-0.5">
                  {selectedCountry}
                  <span className="text-[13px] font-medium text-ink-muted ml-2 tabular-nums">
                    {selectedCity
                      ? scopedSchools.length
                      : schoolsByCountry[selectedCountry]?.length ?? 0}{" "}
                    校
                  </span>
                </h3>
                <p className="text-[11.5px] text-ink-muted mt-1 flex flex-wrap items-center gap-2">
                  {selectedCity && CITIES[selectedCity] ? (
                    <>
                      <span>当前城市：{CITIES[selectedCity].name}</span>
                      <button
                        type="button"
                        onClick={() => setSelectedCity(null)}
                        className="text-oxford underline underline-offset-2 hover:text-oxford-hover"
                      >
                        显示全国
                      </button>
                    </>
                  ) : (
                    <span>按已核验项目数排序 · 点院校看项目清单</span>
                  )}
                </p>
              </div>
              <button
                onClick={resetView}
                className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:bg-paper-well hover:text-ink"
                aria-label="关闭国家面板"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(schoolsByCountry[selectedCountry]?.length ?? 0) > 6 && (
              <div className="px-3.5 py-2.5 border-b border-rule/70">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={schoolQuery}
                    onChange={(e) => setSchoolQuery(e.target.value)}
                    placeholder={`筛选${selectedCountry}院校...`}
                    className="w-full h-8 pl-8 pr-3 rounded-full bg-paper-well text-[12.5px] text-ink placeholder:text-ink-faint focus:outline-none focus:ring-1 focus:ring-oxford/30"
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {selectedList.length === 0 && (
                <div className="px-3.5 py-6 text-center text-[12.5px] text-ink-muted">
                  没有匹配的院校
                </div>
              )}
              {selectedList.map((s) => (
                <Link
                  key={s.id}
                  href={`/map?schoolId=${encodeURIComponent(s.id)}&region=${encodeURIComponent(s.region)}`}
                  className="group block px-3.5 py-2.5 rounded-2xl hover:bg-oxford-soft transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-ink group-hover:text-oxford leading-snug truncate">
                        {s.nameZh || s.nameEn}
                      </div>
                      {s.nameZh && (
                        <div className="text-[11px] text-ink-muted truncate">
                          {s.nameEn}
                        </div>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-secondary">
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-oxford" />
                          {s.programCount} 项
                        </span>
                        <span
                          className={cn(
                            "px-1.5 py-[1px] rounded-full border",
                            s.verifiedCount >= s.programCount * 0.6
                              ? "bg-sage-soft text-sage border-sage/25"
                              : s.verifiedCount > 0
                                ? "bg-brass-soft text-brass border-brass-border/60"
                                : "bg-paper-well text-ink-muted border-rule"
                          )}
                        >
                          {s.verifiedCount >= s.programCount * 0.6
                            ? `资料齐全 · ${s.verifiedCount} 项已核`
                            : s.verifiedCount > 0
                              ? `部分已核 · ${s.verifiedCount} 项`
                              : "待核验"}
                        </span>
                        {s.caseCount > 0 && (
                          <span className="text-status-pass font-medium">
                            {s.caseCount} 案例
                          </span>
                        )}
                        {s.qs2027 &&
                          s.qs2027 !== "待核" &&
                          !s.qs2027.includes("未") && (
                            <span className="text-brass font-medium">
                              QS {s.qs2027}
                            </span>
                          )}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-ink-faint group-hover:text-oxford shrink-0 mt-1 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Link>
              ))}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}
