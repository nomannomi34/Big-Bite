import { useCallback, useEffect, useState } from 'react';
import { CheckCircle, ChefHat, Clock, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Button, Card, EmptyState, Spinner } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { Order, OrderItem, RestaurantTable } from '@/lib/types';

type KitchenOrder = Order & { items: OrderItem[]; table: RestaurantTable | null };

function timeAgo(dateStr: string) {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins === 1) return '1 min ago';
  return `${mins} mins ago`;
}

function urgencyColor(dateStr: string) {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins >= 20) return 'border-red-400 bg-red-50';
  if (mins >= 10) return 'border-amber-400 bg-amber-50';
  return 'border-slate-200 bg-white';
}

export function KitchenDisplay() {
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: orderData }, { data: tableData }] = await Promise.all([
      supabase.from('orders').select('*').in('status', ['sent', 'preparing']).order('created_at'),
      supabase.from('restaurant_tables').select('*'),
    ]);

    const orders = (orderData || []) as Order[];
    const tables = (tableData || []) as RestaurantTable[];
    setTables(tables);

    const withItems = await Promise.all(orders.map(async order => {
      const { data: items } = await supabase.from('order_items').select('*').eq('order_id', order.id);
      return {
        ...order,
        items: ((items || []) as OrderItem[]).filter(i => i.kds_status !== 'served'),
        table: tables.find(t => t.id === order.table_id) || null,
      };
    }));

    setOrders(withItems);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const interval = setInterval(() => void load(), 30000);
    return () => clearInterval(interval);
  }, [load]);

  const markPreparing = async (orderId: string) => {
    setBusy(orderId);
    await supabase.from('orders').update({ status: 'preparing', updated_at: new Date().toISOString() }).eq('id', orderId);
    setOrders(current => current.map(o => o.id === orderId ? { ...o, status: 'preparing' } : o));
    setBusy(null);
  };

  const markReady = async (orderId: string) => {
    setBusy(orderId);
    await supabase.from('orders').update({ status: 'ready', updated_at: new Date().toISOString() }).eq('id', orderId);
    setOrders(current => current.filter(o => o.id !== orderId));
    setBusy(null);
  };

  const orderLabel = (order: KitchenOrder) => {
    if (order.order_type === 'dine_in') return order.table ? `Table ${order.table.table_number}` : 'Dine-in';
    if (order.order_type === 'takeaway') return `Takeaway${order.customer_name ? ` — ${order.customer_name}` : ''}`;
    return `Delivery${order.customer_name ? ` — ${order.customer_name}` : ''}`;
  };

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Kitchen Display"
        subtitle="Live orders — auto refreshes every 30 seconds"
        action={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw size={16} /> Refresh now
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center p-12"><Spinner size={36} /></div>
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState
            icon={ChefHat}
            title="No pending orders"
            message="Orders will appear here when sent from the POS."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {orders.map(order => (
            <div key={order.id} className={`rounded-xl border-2 p-5 transition-colors ${urgencyColor(order.created_at)}`}>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <span className="text-lg font-bold text-slate-800">#{order.order_number}</span>
                  <p className="text-sm font-medium text-slate-600">{orderLabel(order)}</p>
                </div>
                <div className="text-right">
                  <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${order.status === 'preparing' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                    {order.status === 'preparing' ? 'Preparing' : 'New'}
                  </span>
                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1 justify-end"><Clock size={11} /> {timeAgo(order.created_at)}</p>
                </div>
              </div>

              <div className="space-y-1.5 mb-4">
                {order.items.map(item => (
                  <div key={item.id} className="flex items-center gap-2 text-sm">
                    <span className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs flex-shrink-0">{item.quantity}</span>
                    <span className="text-slate-700 font-medium">{item.name}</span>
                    {item.variation_name && <span className="text-slate-400 text-xs">({item.variation_name})</span>}
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                {order.status === 'sent' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void markPreparing(order.id)}
                    loading={busy === order.id}
                    className="flex-1"
                  >
                    <ChefHat size={14} /> Start Preparing
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => void markReady(order.id)}
                  loading={busy === order.id}
                  className="flex-1"
                >
                  <CheckCircle size={14} /> Mark Ready
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-6 text-xs text-slate-400 text-center">
        🔴 Red = 20+ mins old &nbsp;|&nbsp; 🟡 Yellow = 10+ mins old &nbsp;|&nbsp; ⬜ White = Fresh order
      </p>
    </div>
  );
}
