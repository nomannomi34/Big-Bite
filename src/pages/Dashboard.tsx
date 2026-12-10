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

  return (
    <div className="p-6 lg:p-8 bg-pos-bg min-h-screen text-pos-text">
      <PageHeader title="Dashboard" subtitle="Overview of your restaurant today" />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
        {/* 1. Free Tables (Orange) */}
        <div className="rounded-2xl p-5 flex items-center gap-4 bg-pos-warning text-white shadow-lg shadow-orange-500/30">
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <LayoutGrid size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-white/90">Free Tables</p>
            <p className="text-2xl font-bold">{free} / {tables.length}</p>
          </div>
        </div>

        {/* 2. Occupied (Purple) */}
        <div className="rounded-2xl p-5 flex items-center gap-4 bg-pos-purple text-white shadow-lg shadow-purple-500/30">
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <Users size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-white/90">Occupied Tables</p>
            <p className="text-2xl font-bold">{occupied}</p>
          </div>
        </div>

        {/* 3. Today's Orders (Blue) */}
        <div className="rounded-2xl p-5 flex items-center gap-4 bg-pos-primary text-white shadow-lg shadow-blue-500/30">
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <TrendingUp size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-white/90">Today's Orders</p>
            <p className="text-2xl font-bold">{todayOrders}</p>
          </div>
        </div>

        {/* 4. Today's Sales (Green) */}
        <div className="rounded-2xl p-5 flex items-center gap-4 bg-pos-success text-white shadow-lg shadow-green-500/30">
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <DollarSign size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-white/90">Today's Sales</p>
            <p className="text-2xl font-bold">{formatMoney(todaySales, settings)}</p>
          </div>
        </div>
      </div>
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">
        <h3 className="text-xl font-bold text-pos-text mb-5">Table Status</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {tables.map(table => {
            const isFree = table.status === 'free';
            const isOccupied = table.status === 'occupied';
            
            return (
              <div
                key={table.id}
                className={`rounded-2xl p-4 text-center transition-all border-2 ${
                  isFree
                    ? 'bg-white border-slate-200 hover:border-pos-success hover:shadow-md'
                    : isOccupied
                    ? 'bg-orange-50 border-orange-200'
                    : 'bg-blue-50 border-blue-200'
                }`}
              >
                <div className={`w-10 h-10 mx-auto rounded-full flex items-center justify-center mb-2 ${
                  isFree ? 'bg-emerald-100 text-emerald-600' : 
                  isOccupied ? 'bg-orange-100 text-orange-600' : 'bg-blue-100 text-blue-600'
                }`}>
                  <LayoutGrid size={18} />
                </div>
                <p className="font-bold text-slate-800">{table.name || `Table ${table.table_number}`}</p>
                <p className="text-xs text-slate-500 mt-0.5">{table.seats} seats</p>
                <span
                  className={`inline-block mt-3 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                    isFree
                      ? 'bg-emerald-100 text-emerald-700'
                      : isOccupied
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'bg-blue-500 text-white'
                  }`}
                >
                  {table.status}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}