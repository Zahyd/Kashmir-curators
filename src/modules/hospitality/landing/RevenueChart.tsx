import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { useReducedMotion } from 'motion/react';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useTheme } from '@/contexts/ThemeContext';

export default function RevenueChart({ comparisons, selected }: {
  comparisons: { occupancy: number; gross: number }[]; selected: number;
}) {
  const { formatPrice } = useCurrency();
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  const grid = isDark ? 'rgba(250,249,246,0.12)' : '#e6e7df';
  const tick = isDark ? '#c6d1cb' : '#425b50';
  const activeBar = isDark ? '#e4b169' : '#0b3028';
  const mutedBar = isDark ? '#355c4e' : '#bfd3c6';
  const cursor = isDark ? 'rgba(250,249,246,0.06)' : '#f3f2ed';
  return <div aria-hidden="true" className="h-full">
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={comparisons} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={grid} strokeDasharray="3 4"/>
        <XAxis dataKey="occupancy" tickFormatter={n => `${n}%`} interval={0} tickLine={false}
          axisLine={false} tick={{ fontSize: 12, fill: tick }} tickMargin={8}/>
        <Tooltip cursor={{ fill: cursor }} isAnimationActive={false}
          labelFormatter={n => `${n}% occupancy`}
          formatter={n => [formatPrice(Number(n), { decimals: 0 }), 'Gross']}
          contentStyle={{
            borderRadius: 12,
            border: isDark ? '1px solid rgba(250,249,246,0.14)' : 'none',
            backgroundColor: isDark ? '#1b2823' : '#ffffff',
            color: isDark ? '#faf9f6' : '#121513',
            boxShadow: '0 6px 22px #14332621',
            fontSize: 13,
          }}/>
        <Bar dataKey="gross" fill={activeBar} maxBarSize={52} radius={[6,6,0,0]} isAnimationActive={!reduced} animationDuration={230}>
          {comparisons.map(c => <Cell key={c.occupancy} fill={c.occupancy === selected ? activeBar : mutedBar}/>)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}
