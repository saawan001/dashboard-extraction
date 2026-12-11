import { ChartNoAxesColumn } from 'lucide-react';
import { useId, useState } from 'react';
import { graphicColors } from './document-graphics';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChartWidget } from './types';
import { AnalyticsPanel, AnalyticsTable } from './analytics-ui';

const palette = graphicColors;
const tooltipStyle = {
  background: 'var(--surface)',
  color: 'var(--text)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  boxShadow: '0 10px 25px rgba(15, 35, 28, 0.14)',
  padding: '8px 12px',
  fontSize: 13,
};
const tickStyle = { fill: 'var(--muted)', fontSize: 12 };

export default function DocumentChart({ widget }: { widget: ChartWidget }) {
  const [mode, setMode] = useState<'chart' | 'data'>('chart');
  const gradient = useId().replace(/:/g, '');
  const { points, title, kind } = widget;
  const tooltip = <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'var(--muted)', fontWeight: 600, marginBottom: 2 }}
    itemStyle={{ color: 'var(--text)', fontWeight: 600 }}
    cursor={{ fill: 'var(--analytics-tint)', stroke: 'var(--analytics-series)', strokeOpacity: 0.35 }}
    formatter={(value, _name, item) => item.payload?.display ?? String(value)} />;
  const height = kind === 'progress' || kind === 'bar' ? Math.max(236, points.length * 34 + 36) : 272;
  const delta = kind === 'line' && points.length >= 2 && points[0].value > 0
    ? (points[points.length - 1].value - points[0].value) / points[0].value
    : null;
  const chart = kind === 'donut'
    ? <PieChart accessibilityLayer><Pie data={points} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="84%" paddingAngle={3} cornerRadius={4} stroke="none" isAnimationActive={false}>
        {points.map((point, index) => <Cell key={point.label} fill={palette[index % palette.length]} />)}
      </Pie><Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8, color: 'var(--muted)' }} />{tooltip}</PieChart>
    : kind === 'line'
      ? <AreaChart data={points} margin={{ top: 12, right: 20, left: 4, bottom: 8 }} accessibilityLayer>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--analytics-series)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--analytics-series)" stopOpacity={0.01} />
          </linearGradient></defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" strokeOpacity={0.7} vertical={false} />
          <XAxis dataKey="label" tick={tickStyle} axisLine={false} tickLine={false} tickMargin={10} minTickGap={24} />
          <YAxis tick={tickStyle} width={64} domain={['auto', 'auto']} axisLine={false} tickLine={false} />
          {tooltip}<Area name={title} type="monotone" dataKey="value" stroke="var(--analytics-series)" fill={'url(#' + gradient + ')'} fillOpacity={1}
            strokeWidth={2.5} dot={points.length <= 12 ? { r: 3.5, strokeWidth: 2, fill: 'var(--surface)', stroke: 'var(--analytics-series)' } : false}
            activeDot={{ r: 5.5, stroke: 'var(--surface)', strokeWidth: 2, fill: 'var(--analytics-series)' }} isAnimationActive={false} />
        </AreaChart>
      : <BarChart layout="vertical" data={points} margin={{ top: 8, right: 18, left: 8, bottom: 6 }} accessibilityLayer>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" strokeOpacity={0.7} horizontal={false} />
          <XAxis type="number" tick={tickStyle} domain={kind === 'progress' ? [0, 100] : ['auto', 'auto']} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="label" width={118} tick={tickStyle} interval={0} axisLine={false} tickLine={false} />
          {tooltip}<Bar name={title} dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={20}
            background={kind === 'progress' ? { fill: 'var(--analytics-muted-surface)', radius: 6 } : undefined} isAnimationActive={false}>
            {points.map((point, index) => <Cell key={point.label} fill={point.value < 0 ? '#e11d48' : palette[index % palette.length]} />)}
          </Bar>
        </BarChart>;
  const label = { line: 'Trend', donut: 'Composition', bar: 'Comparison', progress: 'Progress' }[kind];
  return <AnalyticsPanel title={title} subtitle={label + (widget.unit ? ' · ' + widget.unit : '')}
    icon={<ChartNoAxesColumn size={17} aria-hidden />}
    actions={<div className="analytics-chart-modes" role="group" aria-label={title + ' display'}>
      <button type="button" aria-pressed={mode === 'chart'} onClick={() => setMode('chart')}>Chart</button>
      <button type="button" aria-pressed={mode === 'data'} onClick={() => setMode('data')}>Data</button>
    </div>}>
    {kind === 'line' && points.length >= 2 && mode === 'chart' && <div className="series-comparison">
      <div><small>{points[0].label}</small><strong>{points[0].display}</strong></div>
      <div><small>{points[points.length - 1].label}</small><strong>{points[points.length - 1].display}</strong></div>
      {delta !== null && <div className={delta > 0 ? 'is-positive' : delta < 0 ? 'is-negative' : undefined}>
        <small>Relative change</small>
        <strong>{new Intl.NumberFormat(undefined, {
          style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1,
        }).format(delta)}</strong>
      </div>}
    </div>}
    {mode === 'data' ? <AnalyticsTable title={title + ' data'} columns={['Label', title]} rows={points.map(point => ({ cells: [point.label, point.display] }))}
      emptyMessage="No values fall within this date range." /> :
      points.length > 1 ? <div className="analytics-plot" aria-label={title + ' chart'} role="group">
        <ResponsiveContainer width="100%" height={height}>{chart}</ResponsiveContainer></div> :
        <div className="analytics-chart-empty">{points[0] ? <><strong>{points[0].display}</strong><span>{points[0].label}</span></> :
          <p>No values fall within this date range.</p>}</div>}
    <div className="analytics-chart-source"><span>Source · {widget.source}</span><span>{points.length} {points.length === 1 ? 'value' : 'values'}</span></div>
  </AnalyticsPanel>;
}
