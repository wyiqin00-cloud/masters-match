"use client";

import React, { useEffect, useMemo, useState } from "react";
import { geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import worldAtlas from "world-atlas/countries-50m.json";

const STUDY_ARCS: [number, number][][] = [
  // Guangzhou -> London
  [
    [113.26, 23.13],
    [-0.12, 51.5],
  ],
  // Guangzhou -> Paris / Rotterdam
  [
    [113.26, 23.13],
    [4.47, 51.92],
  ],
  // Guangzhou -> Singapore
  [
    [113.26, 23.13],
    [103.82, 1.35],
  ],
  // Guangzhou -> Sydney
  [
    [113.26, 23.13],
    [151.2, -33.86],
  ],
  // London -> New York
  [
    [-0.12, 51.5],
    [-74.0, 40.71],
  ],
];

interface Props {
  className?: string;
  size?: number;
  rotateSlowly?: boolean;
}

export function VintageGlobe({
  className = "",
  size = 680,
  rotateSlowly = true,
}: Props) {
  const [lonOffset, setLonOffset] = useState(-85);

  useEffect(() => {
    if (!rotateSlowly) return;
    const id = window.setInterval(() => {
      setLonOffset((prev) => (prev + 0.18) % 360);
    }, 50);
    return () => window.clearInterval(id);
  }, [rotateSlowly]);

  const countries = useMemo(() => {
    const topo = worldAtlas as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    return feature(topo, topo.objects.countries);
  }, []);

  const graticule = useMemo(() => geoGraticule10(), []);

  const { landPath, gratPath, arcPaths, spherePath } = useMemo(() => {
    const projection = geoOrthographic()
      .scale(size * 0.46)
      .translate([size / 2, size / 2])
      .rotate([lonOffset, -22, 0])
      .clipAngle(90);

    const pathGen = geoPath(projection);

    return {
      spherePath: pathGen({ type: "Sphere" }) ?? "",
      gratPath: pathGen(graticule) ?? "",
      landPath: pathGen(countries) ?? "",
      arcPaths: STUDY_ARCS.map(
        (coords) =>
          pathGen({
            type: "LineString",
            coordinates: coords,
          }) ?? ""
      ).filter(Boolean),
    };
  }, [countries, graticule, lonOffset, size]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="vintage-ocean" cx="38%" cy="34%" r="68%">
          <stop offset="0%" stopColor="#C8DCE2" />
          <stop offset="65%" stopColor="#AFC6CE" />
          <stop offset="100%" stopColor="#94AEB8" />
        </radialGradient>
        <filter id="globe-shadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow
            dx="0"
            dy="12"
            stdDeviation="16"
            floodColor="#1C3554"
            floodOpacity="0.14"
          />
        </filter>
      </defs>

      <g filter="url(#globe-shadow)">
        {/* Ocean sphere */}
        <path
          d={spherePath}
          fill="url(#vintage-ocean)"
          stroke="#5C5846"
          strokeWidth="1.4"
        />

        {/* Latitude / Longitude graticule */}
        <path
          d={gratPath}
          fill="none"
          stroke="rgba(28, 53, 84, 0.14)"
          strokeWidth="0.7"
        />

        {/* Landmasses in muted olive-kraft */}
        <path
          d={landPath}
          fill="#ADA985"
          stroke="#5E5A48"
          strokeWidth="0.75"
          strokeLinejoin="round"
        />

        {/* Dotted vermilion study routes */}
        {arcPaths.map((d, idx) => (
          <path
            key={idx}
            d={d}
            fill="none"
            stroke="#B54434"
            strokeWidth="1.6"
            strokeDasharray="4 6"
            strokeLinecap="round"
            opacity="0.82"
          />
        ))}
      </g>
    </svg>
  );
}
