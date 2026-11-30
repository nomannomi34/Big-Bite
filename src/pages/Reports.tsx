import { useCallback, useEffect, useState } from 'react';
import { BarChart2, Calendar, Clock, CreditCard, List, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Card, EmptyState, Spinner } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import type { Settings } from '@/lib/types';

interface DailySale { date: string; total: number; orders: number; }
interface BestItem { name: string; quantity: number; revenue: number; }
interface PeakHour { hour: number; orders: number; }
interface Summary { total: number; orders: number; avg: number; }
interface OrderDetail {
  id: string; order_number: number; order_type: string; status: string;
  created_at: string; total: number; customer_name: string | null;
  items: { name: string; quantity: number; price: number }[];
  payments: { method: string; amount: number }[];
}
interface PaymentBreakdown { method: string; total: number; count: number; }

export function Reports() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'analytics' | 'orders' | 'payments'>('analytics');
  const [range, setRange] = useState<'7' | '30' | '90'>('30');

  // Analytics
  const [summary, setSummary] = useState<Summary>({ total: 0, orders: 0, avg: 0 });
  const [dailySales, setDailySales] = useState<DailySale[]>([]);
  const [bestItems, setBestItems] = useState<BestItem[]>([]);
  const [peakHours, setPeakHours] = useState<PeakHour[]>([]);

  // Order history
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [orderList, setOrderList] = useState<OrderDetail[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);

  // Payment breakdown
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payBreakdown, setPayBreakdown] = useState<PaymentBreakdown[]>([]);
  const [payTotal, setPayTotal] = useState(0);
  const [payLoading, setPayLoading] = useState(false);

  const loadAnalytics = useCallback(async (days: string) => {
    setLoading(true);
    const since = new Date();
    since.setDate(since.getDate() - Number(days));
    const sinceStr = since.toISOString();

    const [restaurantSettings, { data: payments }, { data: orders }, { data: orderItems }, { data: recoveries }] = await Promise.all([
      getSettings(),
      supabase.from('payments').select('amount, paid_at').gte('paid_at', sinceStr),
      supabase.from('orders').select('id, created_at, status').eq('status', 'paid').gte('created_at', sinceStr),
      supabase.from('order_items').select('name, quantity, price, order_id'),
            supabase.from('khata_entries').select('amount, created_at').eq('type', 'credit').gte('created_at', sinceStr)
    ]);
    setSettings(restaurantSettings);

    const paidIds = new Set((orders || []).map(o => o.id));
    const paidItems = (orderItems || []).filter(i => paidIds.has(i.order_id));
    
    const paymentRevenue = (payments || []).reduce((s, p) => s + Number(p.amount), 0);
    const recoveryRevenue = (recoveries || []).reduce((s, r) => s + Number(r.amount), 0);
    const totalRevenue = paymentRevenue + recoveryRevenue;
    
    const totalOrders = (orders || []).length;
    setSummary({ total: totalRevenue, orders: totalOrders, avg: totalOrders > 0 ? (paymentRevenue / totalOrders) : 0 });

    const dailyMap: Record<string, DailySale> = {};
    (payments || []).forEach(p => {
      const date = new Date(p.paid_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      if (!dailyMap[date]) dailyMap[date] = { date, total: 0, orders: 0 };
      dailyMap[date].total += Number(p.amount);
      dailyMap[date].orders += 1;
    });
    (recoveries || []).forEach(r => {
      const date = new Date(r.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      if (!dailyMap[date]) dailyMap[date] = { date, total: 0, orders: 0 };
      dailyMap[date].total += Number(r.amount);
      dailyMap[date].orders += 1; 
    });

    setDailySales(Object.values(dailyMap).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()).slice(-14));

    const itemMap: Record<string, BestItem> = {};
    paidItems.forEach(i => {
      if (!itemMap[i.name]) itemMap[i.name] = { name: i.name, quantity: 0, revenue: 0 };
      itemMap[i.name].quantity += i.quantity;
      itemMap[i.name].revenue += Number(i.price) * i.quantity;
    });
    setBestItems(Object.values(itemMap).sort((a, b) => b.quantity - a.quantity).slice(0, 8));

    const hourMap: Record<number, number> = {};
    (orders || []).forEach(o => { const h = new Date(o.created_at).getHours(); hourMap[h] = (hourMap[h] || 0) + 1; });
    setPeakHours(Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: hourMap[h] || 0 })).filter(h => h.orders > 0).sort((a, b) => b.orders - a.orders).slice(0, 6));
    setLoading(false);
  }, []);

  const loadOrders = useCallback(async (dateStr: string) => {
    setOrdersLoading(true);
    const start = new Date(dateStr); start.setHours(0, 0, 0, 0);
    const end = new Date(dateStr); end.setHours(23, 59, 59, 999);

    const { data: orders } = await supabase.from('orders').select('*')
      .eq('status', 'paid').gte('created_at', start.toISOString()).lte('created_at', end.toISOString())
      .order('created_at', { ascending: false });

    if (!orders || orders.length === 0) { setOrderList([]); setOrdersLoading(false); return; }

    const orderIds = orders.map(o => o.id);
    const [{ data: allItems }, { data: allPayments }] = await Promise.all([
      supabase.from('order_items').select('*').in('order_id', orderIds),
      supabase.from('payments').select('*').in('order_id', orderIds),
    ]);

    const result: OrderDetail[] = orders.map(o => ({
      id: o.id, order_number: o.order_number, order_type: o.order_type,
      status: o.status, created_at: o.created_at, total: Number(o.total),
      customer_name: o.customer_name || null,
      items: (allItems || []).filter(i => i.order_id === o.id).map(i => ({ name: i.name, quantity: i.quantity, price: Number(i.price) })),
      payments: (allPayments || []).filter(p => p.order_id === o.id).map(p => ({ method: p.method, amount: Number(p.amount) })),
    }));
    setOrderList(result);
    setOrdersLoading(false);
  }, []);

  const loadPayments = useCallback(async (dateStr: string) => {
    setPayLoading(true);
    const start = new Date(dateStr); start.setHours(0, 0, 0, 0);
    const end = new Date(dateStr); end.setHours(23, 59, 59, 999);

    // Dono tables se data fetch karein: Normal payments aur Khata Recovery
    const [{ data: payments }, { data: recoveries }] = await Promise.all([
      supabase.from('payments').select('method, amount, created_at').gte('created_at', start.toISOString()).lte('created_at', end.toISOString()),
      supabase.from('khata_entries').select('method, amount, created_at').eq('type', 'credit').gte('created_at', start.toISOString()).lte('created_at', end.toISOString())
    ]);

    const map: Record<string, PaymentBreakdown> = {};
    let total = 0;
    
    // Normal Payments calculate karein
    (payments || []).forEach(p => {
      const m = p.method || 'cash';
      if (!map[m]) map[m] = { method: m, total: 0, count: 0 };
      map[m].total += Number(p.amount);
      map[m].count += 1;
      total += Number(p.amount);
    });

    // Khata Recoveries calculate karein
    (recoveries || []).forEach(r => {
      const m = r.method || 'cash';
      if (!map[m]) map[m] = { method: m, total: 0, count: 0 };
      map[m].total += Number(r.amount);
      map[m].count += 1;
      total += Number(r.amount);
    });

    setPayBreakdown(Object.values(map).sort((a, b) => b.total - a.total));
    setPayTotal(total);
    setPayLoading(false);
  }, []);

  useEffect(() => { void loadAnalytics(range); }, [loadAnalytics, range]);
  useEffect(() => { if (tab === 'orders') void loadOrders(orderDate); }, [tab, orderDate, loadOrders]);
  useEffect(() => { if (tab === 'payments') void loadPayments(payDate); }, [tab, payDate, loadPayments]);

  const maxSale = Math.max(...dailySales.map(d => d.total), 1);
  const maxHour = Math.max(...peakHours.map(h => h.orders), 1);

  function hourLabel(h: number) {
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hour = h % 12 === 0 ? 12 : h % 12;
    return `${hour}:00 ${ampm}`;
  }

  function typeLabel(t: string) {
    if (t === 'dine_in') return 'Dine-in';
    if (t === 'takeaway') return 'Takeaway';
    return 'Delivery';
  }

  function methodColor(m: string) {
    if (m === 'cash') return 'bg-emerald-100 text-emerald-700';
    if (m === 'jazzcash') return 'bg-red-100 text-red-700';
    if (m === 'easypaisa') return 'bg-green-100 text-green-700';
    if (m === 'card') return 'bg-blue-100 text-blue-700';
    return 'bg-slate-100 text-slate-700';
  }

  return (
    <div className="p-6 lg:p-8">
      <PageHeader title="Reports & Analytics" subtitle="Sales, order history, and payment breakdown" />

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        <button onClick={() => setTab('analytics')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'analytics' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><BarChart2 size={14} /> Analytics</button>
        <button onClick={() => setTab('orders')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'orders' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><List size={14} /> Order History</button>
        <button onClick={() => setTab('payments')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'payments' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Wallet size={14} /> Payment Summary</button>
      </div>

      {/* ANALYTICS TAB */}
      {tab === 'analytics' && (
        <>
          <div className="flex gap-2 mb-5">
            {(['7', '30', '90'] as const).map(d => (
              <button key={d} onClick={() => setRange(d)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${range === d ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>Last {d} days</button>
            ))}
          </div>
          {loading ? <div className="flex justify-center p-12"><Spinner size={36} /></div> : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  { icon: TrendingUp, label: 'Total Revenue', value: formatMoney(summary.total, settings), color: 'text-emerald-600' },
                  { icon: ShoppingBag, label: 'Total Orders', value: String(summary.orders), color: 'text-blue-600' },
                  { icon: BarChart2, label: 'Avg Order Value', value: formatMoney(summary.avg, settings), color: 'text-amber-600' },
                ].map(card => (
                  <Card key={card.label} className="p-5 flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center ${card.color}`}><card.icon size={22} /></div>
                    <div><p className="text-sm text-slate-500">{card.label}</p><p className={`text-2xl font-bold ${card.color}`}>{card.value}</p></div>
                  </Card>
                ))}
              </div>

              <Card className="p-5">
                <h3 className="font-semibold text-slate-800 mb-4">Daily Sales</h3>
                {dailySales.length === 0 ? <p className="text-sm text-slate-400">No sales data in this period.</p> : (
                  <div className="flex items-end gap-2 h-40 overflow-x-auto pb-2">
                    {dailySales.map(day => (
                      <div key={day.date} className="flex flex-col items-center gap-1 min-w-[42px]">
                        <span className="text-xs text-slate-500">{formatMoney(day.total, settings).replace('Rs ', '')}</span>
                        <div className="w-8 rounded-t-md bg-amber-400 transition-all" style={{ height: `${Math.max(4, (day.total / maxSale) * 120)}px` }} />
                        <span className="text-xs text-slate-400 whitespace-nowrap">{day.date}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="p-5">
                  <h3 className="font-semibold text-slate-800 mb-4">Best Selling Items</h3>
                  {bestItems.length === 0 ? <p className="text-sm text-slate-400">No data available.</p> : (
                    <div className="space-y-3">
                      {bestItems.map((item, i) => (
                        <div key={item.name} className="flex items-center gap-3">
                          <span className="w-6 text-sm font-bold text-slate-400">#{i + 1}</span>
                          <div className="flex-1">
                            <div className="flex justify-between text-sm mb-1"><span className="font-medium text-slate-700">{item.name}</span><span className="text-slate-500">{item.quantity} sold</span></div>
                            <div className="w-full h-2 bg-slate-100 rounded-full"><div className="h-2 bg-amber-400 rounded-full" style={{ width: `${(item.quantity / bestItems[0].quantity) * 100}%` }} /></div>
                          </div>
                          <span className="text-sm font-semibold text-emerald-600 w-24 text-right">{formatMoney(item.revenue, settings)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
                <Card className="p-5">
                  <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2"><Clock size={16} className="text-amber-500" /> Peak Hours</h3>
                  {peakHours.length === 0 ? <p className="text-sm text-slate-400">No data available.</p> : (
                    <div className="space-y-3">
                      {peakHours.map(h => (
                        <div key={h.hour} className="flex items-center gap-3">
                          <span className="text-sm font-medium text-slate-600 w-20">{hourLabel(h.hour)}</span>
                          <div className="flex-1 h-2 bg-slate-100 rounded-full"><div className="h-2 bg-blue-400 rounded-full" style={{ width: `${(h.orders / maxHour) * 100}%` }} /></div>
                          <span className="text-sm text-slate-500 w-16 text-right">{h.orders} orders</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
        </>
      )}

      {/* ORDER HISTORY TAB */}
      {tab === 'orders' && (
        <div>
          <div className="flex items-center gap-3 mb-5">
            <Calendar size={16} className="text-slate-400" />
            <input type="date" value={orderDate} onChange={e => setOrderDate(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-3 py-2" />
            <span className="text-sm text-slate-500">{orderList.length} orders</span>
          </div>

          {ordersLoading ? <div className="flex justify-center p-12"><Spinner size={32} /></div> :
            orderList.length === 0 ? <Card><EmptyState icon={ShoppingBag} title="Is date ka koi order nahi mila" message="Doosri date choose karo." /></Card> : (
              <div className="space-y-3">
                {orderList.map(order => (
                  <Card key={order.id} className="overflow-hidden">
                    <button className="w-full text-left px-5 py-4 hover:bg-slate-50 transition-colors" onClick={() => setExpandedOrder(expandedOrder === order.id ? null : order.id)}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <span className="font-bold text-slate-800 text-lg">#{order.order_number}</span>
                          <span className="text-sm text-slate-500">{typeLabel(order.order_type)}</span>
                          {order.customer_name && <span className="text-sm text-slate-500">— {order.customer_name}</span>}
                          <span className="text-xs text-slate-400">{new Date(order.created_at).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          {order.payments.map((p, i) => (
                            <span key={i} className={`text-xs font-semibold px-2 py-1 rounded-full uppercase ${methodColor(p.method)}`}>{p.method}</span>
                          ))}
                          <span className="font-bold text-slate-800">{formatMoney(order.total, settings)}</span>
                          <span className="text-slate-400 text-xs">{expandedOrder === order.id ? '▲' : '▼'}</span>
                        </div>
                      </div>
                    </button>

                    {expandedOrder === order.id && (
                      <div className="border-t border-slate-100 px-5 py-4 bg-slate-50">
                        <p className="text-xs font-medium text-slate-500 mb-3">Order Items:</p>
                        <div className="space-y-2">
                          {order.items.map((item, i) => (
                            <div key={i} className="flex justify-between text-sm">
                              <span className="text-slate-700">{item.quantity}x {item.name}</span>
                              <span className="font-medium text-slate-800">{formatMoney(item.price * item.quantity, settings)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="border-t border-slate-200 mt-3 pt-3 flex justify-between font-bold text-slate-800">
                          <span>Total</span>
                          <span>{formatMoney(order.total, settings)}</span>
                        </div>
                        <div className="mt-2 flex gap-2 flex-wrap">
                          {order.payments.map((p, i) => (
                            <span key={i} className={`text-xs font-semibold px-3 py-1.5 rounded-full uppercase ${methodColor(p.method)}`}>{p.method}: {formatMoney(p.amount, settings)}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
        </div>
      )}

      {/* PAYMENT SUMMARY TAB */}
      {tab === 'payments' && (
        <div>
          <div className="flex items-center gap-3 mb-5">
            <Calendar size={16} className="text-slate-400" />
            <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-3 py-2" />
          </div>

          {payLoading ? <div className="flex justify-center p-12"><Spinner size={32} /></div> :
            payBreakdown.length === 0 ? <Card><EmptyState icon={CreditCard} title="Is date ka koi payment record nahi" message="Doosri date choose karo." /></Card> : (
              <div className="space-y-4">
                <Card className="p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-slate-800">Payment Breakdown</h3>
                    <span className="text-xl font-bold text-emerald-600">{formatMoney(payTotal, settings)}</span>
                  </div>
                  <div className="space-y-4">
                    {payBreakdown.map(p => (
                      <div key={p.method}>
                        <div className="flex justify-between items-center mb-1">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-bold px-3 py-1 rounded-full uppercase ${methodColor(p.method)}`}>{p.method}</span>
                            <span className="text-sm text-slate-500">{p.count} payments</span>
                          </div>
                          <span className="font-bold text-slate-800">{formatMoney(p.total, settings)}</span>
                        </div>
                        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-3 rounded-full transition-all ${p.method === 'cash' ? 'bg-emerald-400' : p.method === 'jazzcash' ? 'bg-red-400' : p.method === 'easypaisa' ? 'bg-green-500' : 'bg-blue-400'}`} style={{ width: `${(p.total / payTotal) * 100}%` }} />
                        </div>
                        <div className="text-right text-xs text-slate-400 mt-0.5">{((p.total / payTotal) * 100).toFixed(1)}%</div>
                      </div>
                    ))}
                  </div>
                </Card>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {payBreakdown.map(p => (
                    <Card key={p.method} className="p-4 text-center">
                      <span className={`text-xs font-bold px-2 py-1 rounded-full uppercase ${methodColor(p.method)}`}>{p.method}</span>
                      <p className="text-xl font-bold text-slate-800 mt-2">{formatMoney(p.total, settings)}</p>
                      <p className="text-xs text-slate-400">{p.count} payments</p>
                    </Card>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
