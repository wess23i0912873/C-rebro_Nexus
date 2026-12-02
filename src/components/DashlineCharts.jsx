import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip
} from 'recharts';

export default function DashlineCharts({ data, formatBRL, formatMonthAxis }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <XAxis dataKey="monthKey" tickFormatter={formatMonthAxis} stroke="#64748b" fontSize={11} tickLine={false} />
        <YAxis stroke="#64748b" fontSize={11} tickLine={false} tickFormatter={value => `R$${value}`} />
        <Tooltip
          contentStyle={{ backgroundColor: '#0b0f19', borderColor: '#192234', borderRadius: '12px' }}
          formatter={value => [formatBRL(value), '']}
        />
        <Bar dataKey="entradas" fill="#10b981" radius={[4, 4, 0, 0]} />
        <Bar dataKey="saidas" fill="#f43f5e" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
