"use client";

import {
  Area,
  AreaChart as RechartsAreaChart,
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart as RechartsPieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

/** Chart series colors — tokens --chart-1..6 defined in globals.css, theme-reactive. */
export const CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "hsl(var(--chart-6))",
];

function ChartTooltipContent({
  active,
  payload,
  label,
  valueFormatter,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string | number;
  valueFormatter?: (value: number | string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-md">
      {label !== undefined && <p className="mb-1 font-medium text-popover-foreground">{label}</p>}
      <div className="space-y-0.5">
        {payload.map((entry, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
            <span className="text-muted-foreground">{entry.name}:</span>
            <span className="font-medium tabular-nums text-popover-foreground">
              {entry.value !== undefined ? (valueFormatter ? valueFormatter(entry.value) : entry.value) : "—"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

type SeriesKey = { key: string; label: string; color?: string };

export function LineChart({
  data,
  xKey,
  series,
  className,
  height = 240,
  valueFormatter,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: SeriesKey[];
  className?: string;
  height?: number;
  valueFormatter?: (value: number | string) => string;
}) {
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={32} />
          <Tooltip content={<ChartTooltipContent valueFormatter={valueFormatter} />} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color ?? CHART_COLORS[i % CHART_COLORS.length]}
              fill={s.color ?? CHART_COLORS[i % CHART_COLORS.length]}
              fillOpacity={0.12}
              strokeWidth={2}
            />
          ))}
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BarChart({
  data,
  xKey,
  series,
  className,
  height = 240,
  stacked = false,
  valueFormatter,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: SeriesKey[];
  className?: string;
  height?: number;
  stacked?: boolean;
  valueFormatter?: (value: number | string) => string;
}) {
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={32} />
          <Tooltip content={<ChartTooltipContent valueFormatter={valueFormatter} />} cursor={{ fill: "hsl(var(--muted))" }} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? "stack" : undefined}
              fill={s.color ?? CHART_COLORS[i % CHART_COLORS.length]}
              radius={stacked ? 0 : [4, 4, 0, 0]}
              maxBarSize={48}
            />
          ))}
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DonutChart({
  data,
  className,
  height = 200,
  valueFormatter,
}: {
  data: Array<{ name: string; value: number; color?: string }>;
  className?: string;
  height?: number;
  valueFormatter?: (value: number | string) => string;
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  return (
    <div className={cn("w-full", className)}>
      {/* The chart's own fixed-height box holds only the pie — Recharts' built-in
          <Legend> would otherwise compete with the pie for height inside that box,
          shrinking it to a sliver once there are more than a handful of categories. */}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <RechartsPieChart>
            <Tooltip content={<ChartTooltipContent valueFormatter={valueFormatter} />} />
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="60%" outerRadius="85%" paddingAngle={total > 0 ? 2 : 0} strokeWidth={0}>
              {data.map((entry, i) => (
                <Cell key={entry.name} fill={entry.color ?? CHART_COLORS[i % CHART_COLORS.length]} />
              ))}
            </Pie>
          </RechartsPieChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {data.map((entry, i) => (
          <li key={entry.name} className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color ?? CHART_COLORS[i % CHART_COLORS.length] }} />
            {entry.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
