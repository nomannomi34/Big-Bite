import { useState, useEffect } from 'react';
import { PageHeader } from '@/components/Layout';
import { LayoutGrid, Users, Clock, TrendingUp, DollarSign } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getSettings, formatMoney } from '@/lib/settings';
import type { RestaurantTable, Settings } from '@/lib/types';

export function Dashboard() {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [todaySales, setTodaySales] = useState(0);
  const [todayOrders, setTodayOrders] = useState(0);

  useEffect(() => {
    (async () => {
      const s = await getSettings();
      setSettings(s);

      const { data: t } = await supabase.from('restaurant_tables').select('*').order('table_number');
      if (t) setTables(t as RestaurantTable[]);

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const { data: orders } = await supabase
        .from('orders')
        .select('total, status')
        .gte('created_at', today.toISOString())
        .neq('status', 'cancelled');

      if (orders) {
        setTodayOrders(orders.length);
        setTodaySales(orders.reduce((sum, o) => sum + Number(o.total), 0));
      }
    })();
  }, []);

  const free = tables.filter(t => t.status === 'free').length;
  const occupied = tables.filter(t => t.status === 'occupied').length;
  const reserved = tables.filter(t => t.status === 'reserved').length;

  const stats = [
    { label: 'Free Tables', value: `${free}/${tables.length}`, icon: LayoutGrid, color: 'bg-emerald-500' },
    { label: 'Occupied', value: occupied, icon: Users, color: 'bg-amber-500' },
    { label: "Today's Orders", value: todayOrders, icon: TrendingUp, color: 'bg-blue-500' },
    { label: "Today's Sales", value: formatMoney(todaySales, settings), icon: DollarSign, color: 'bg-purple-500' },
  ];

  return (
    <div className="p-6 lg:p-8 bg-pos-bg min-h-screen text-pos-text">
      <PageHeader title="Dashboard" subtitle="Overview of your restaurant today" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map(stat => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100">
              <div className={`inline-flex items-center justify-center w-10 h-10 rounded-xl ${stat.color} text-white mb-3`}>
                <Icon size={20} />
              </div>
              <p className="text-2xl font-bold text-slate-800">{stat.value}</p>
              <p className="text-sm text-slate-500 mt-0.5">{stat.label}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
        <h3 className="text-lg font-semibold text-slate-800 mb-4">Table Status</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {tables.map(table => (
            <div
              key={table.id}
              className={`rounded-xl p-4 text-center border-2 transition-all ${
                table.status === 'free'
                  ? 'bg-emerald-50 border-emerald-200'
                  : table.status === 'occupied'
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-blue-50 border-blue-200'
              }`}
            >
              <p className="font-semibold text-slate-700">{table.name || `Table ${table.table_number}`}</p>
              <p className="text-xs text-slate-500 mt-1">{table.seats} seats</p>
              <span
                className={`inline-block mt-2 px-2 py-0.5 rounded-full text-xs font-medium ${
                  table.status === 'free'
                    ? 'bg-emerald-200 text-emerald-800'
                    : table.status === 'occupied'
                    ? 'bg-amber-200 text-amber-800'
                    : 'bg-blue-200 text-blue-800'
                }`}
              >
                {table.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
