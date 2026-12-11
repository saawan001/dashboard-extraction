import { ChartNoAxesColumn } from 'lucide-react';
import { useState } from 'react';
import { graphicColors } from './document-graphics';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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
  const { points, title, kind } = widget;
  const tooltip = <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'var(--muted)', fontWeight: 600, marginBottom: 2 }}
    itemStyle={{ color: 'var(--text)', fontWeight: 600 }}
    cursor={{ fill: 'var(--analytics-tint)', stroke: 'var(--analytics-series)', strokeOpacity: 0.35 }}
    formatter={(value, _name, item) => item.payload?.display ?? String(value)} />;
  const height = Math.max(236, points.length * 34 + 36);
  const chart = <BarChart layout="vertical" data={points} margin={{ top: 8, right: 18, left: 8, bottom: 6 }} accessibilityLayer>
    <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" strokeOpacity={0.7} horizontal={false} />
    <XAxis type="number" tick={tickStyle} domain={kind === 'progress' ? [0, 100] : ['auto', 'auto']} axisLine={false} tickLine={false} />
    <YAxis type="category" dataKey="label" width={118} tick={tickStyle} interval={0} axisLine={false} tickLine={false} />
    {tooltip}<Bar name={title} dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={20}
      background={kind === 'progress' ? { fill: 'var(--analytics-muted-surface)', radius: 6 } : undefined} isAnimationActive={false}>
      {points.map((point, index) => <Cell key={point.label} fill={point.value < 0 ? '#e11d48' : palette[index % palette.length]} />)}
    </Bar>
  </BarChart>;
  const label = { line: 'Comparison', bar: 'Comparison', progress: 'Progress', donut: 'Comparison' }[kind];
  return <AnalyticsPanel title={title} subtitle={label + (widget.unit ? ' · ' + widget.unit : '')}
    icon={<ChartNoAxesColumn size={17} aria-hidden />}
    actions={<div className="analytics-chart-modes" role="group" aria-label={title + ' display'}>
      <button type="button" aria-pressed={mode === 'chart'} onClick={() => setMode('chart')}>Chart</button>
      <button type="button" aria-pressed={mode === 'data'} onClick={() => setMode('data')}>Data</button>
    </div>}>
    {mode === 'data' ? <AnalyticsTable title={title + ' data'} columns={['Label', title]} rows={points.map(point => ({ cells: [point.label, point.display] }))}
      emptyMessage="No values fall within this date range." /> :
      points.length > 1 ? <div className="analytics-plot" aria-label={title + ' chart'} role="group">
        <ResponsiveContainer width="100%" height={height}>{chart}</ResponsiveContainer></div> :
        <div className="analytics-chart-empty">{points[0] ? <><strong>{points[0].display}</strong><span>{points[0].label}</span></> :
          <p>No values fall within this date range.</p>}</div>}
    <div className="analytics-chart-source"><span>Source · {widget.source}</span><span>{points.length} {points.length === 1 ? 'value' : 'values'}</span></div>
  </AnalyticsPanel>;
}
