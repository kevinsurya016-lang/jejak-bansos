"use client";

import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";

// Palet Dark Label: Amber, Teal, Bone, Neutral Slate
const COLORS = ["#E8913C", "#2E6B72", "#EDE7DC", "#9EA5A8", "#6C7378", "#d97706", "#3b82f6", "#10b981"];

const TOOLTIP_STYLE = {
  backgroundColor: "#101317",
  border: "1px solid rgba(237, 231, 220, 0.22)",
  borderRadius: "6px",
  fontSize: "12px",
  color: "#EDE7DC",
};

export function BarBox({ data, x, y, label, height = 260 }: { data: Record<string, string | number>[]; x: string; y: string; label?: string; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -12, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(237, 231, 220, 0.10)" vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: "#9EA5A8" }} axisLine={{ stroke: "rgba(237, 231, 220, 0.16)" }} tickLine={false} interval={0} angle={-18} textAnchor="end" height={56} />
          <YAxis tick={{ fontSize: 11, fill: "#9EA5A8" }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(237, 231, 220, 0.04)" }} />
          <Bar dataKey={y} radius={[2, 2, 0, 0]} maxBarSize={42}>
            {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PieBox({ data, name, value, height = 260 }: { data: Record<string, string | number>[]; name: string; value: string; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label="Diagram proporsi">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey={value} nameKey={name} innerRadius={54} outerRadius={84} paddingAngle={3} stroke="#101317" strokeWidth={2}>
            {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ fontSize: 11, color: "#9EA5A8" }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineBox({ data, x, y, height = 240 }: { data: Record<string, string | number>[]; x: string; y: string; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label="Tren pengajuan">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ left: -12, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(237, 231, 220, 0.10)" vertical={false} />
          <XAxis dataKey={x} tick={{ fontSize: 11, fill: "#9EA5A8" }} axisLine={{ stroke: "rgba(237, 231, 220, 0.16)" }} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "#9EA5A8" }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Line type="monotone" dataKey={y} stroke="#E8913C" strokeWidth={2} dot={{ r: 3.5, fill: "#E8913C", stroke: "#101317", strokeWidth: 1.5 }} activeDot={{ r: 5, fill: "#EDE7DC" }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
