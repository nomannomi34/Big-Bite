import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gift, MapPin, Phone, Plus, Search, ShoppingBag, Users } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Spinner } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import {
  getCustomerAddresses, getCustomerOrders, isValidPhone, normalizePhone, upsertCustomer,
  type CustomerOrderRow, type CustomerRecord,
} from '@/lib/customers';
import type { OrderItem, OrderType, Settings } from '@/lib/types';

const TYPE_LABEL: Record<OrderType, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };

function itemLabel(item: OrderItem) {
  if (item.variation_name && !item.name.includes(item.variation_name)) return `${item.name} (${item.variation_name})`;
  return item.name;
}

function statusBadge(status: string) {
  if (status === 'paid') return <Badge color="green">Paid</Badge>;
  if (status === 'cancelled') return <Badge color="red">Cancelled</Badge>;
  return <Badge color="amber">Unpaid</Badge>;
}

export function Customers() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [formError, setFormError] = useState('');

  const [selected, setSelected] = useState<CustomerRecord | null>(null);
  const [history, setHistory] = useState<CustomerOrderRow[]>([]);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data }, restaurantSettings] = await Promise.all([
      supabase.from('customers').select('*').order('updated_at', { ascending: false }),
      getSettings(),
    ]);
    setCustomers((data || []) as CustomerRecord[]);
    setSettings(restaurantSettings);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = search.replace(/\D/g, '');
    if (!q) return customers;
    return customers.filter(c =>
      (c.name || '').toLowerCase().includes(q) || (digits.length >= 3 && (c.phone || '').includes(digits)));
  }, [customers, search]);

  const openDetail = async (customer: CustomerRecord) => {
    setSelected(customer);
    setHistory([]);
    setAddresses([]);
    setHistoryLoading(true);
    const [rows, addrs] = await Promise.all([
      getCustomerOrders(customer.phone),
      getCustomerAddresses(customer.phone, customer.address),
    ]);
    setHistory(rows);
    setAddresses(addrs);
    setHistoryLoading(false);
  };

  const stats = useMemo(() => {
    const valid = history.filter(r => r.order.status !== 'cancelled');
    const paid = history.filter(r => r.order.status === 'paid');
    return {
      orders: valid.length,
      spent: paid.reduce((s, r) => s + Number(r.order.total), 0),
      last: history[0]?.order.created_at || null,
    };
  }, [history]);

  const addCustomer = async () => {
    setFormError('');
    if (!isValidPhone(phone)) { setFormError('Phone number poora likho (kam az kam 10 digits).'); return; }
    setSaving(true);
    const saved = await upsertCustomer({ name, phone, address });
    setSaving(false);
    if (!saved) { setFormError('Customer save nahi hua. Dobara try karo.'); return; }
    setModalOpen(false);
    setName(''); setPhone(''); setAddress('');
    void load();
  };

  const addPoints = async (customer: CustomerRecord, points: number) => {
    const next = Math.max(0, (customer.loyalty_points || 0) + points);
    await supabase.from('customers').update({ loyalty_points: next, updated_at: new Date().toISOString() }).eq('id', customer.id);
    setCustomers(cur => cur.map(c => c.id === customer.id ? { ...c, loyalty_points: next } : c));
    setSelected(cur => cur && cur.id === customer.id ? { ...cur, loyalty_points: next } : cur);
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Customer Management"
        subtitle="Customer list, poori order history, aur loyalty points"
        action={<Button onClick={() => setModalOpen(true)}><Plus size={16} /> Add Customer</Button>}
      />

      <div className="mb-5 relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Naam ya phone number se dhoondo..."
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-amber-400"
        />
      </div>

      {filtered.length === 0 ? (
        <Card><EmptyState icon={Users} title="Koi customer nahi mila" message={search ? 'Search se koi customer nahi mila.' : 'Pehla customer add karo, ya delivery/takeaway order lo to khud save ho jayega.'} /></Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(customer => (
            <button key={customer.id} onClick={() => void openDetail(customer)} className="text-left rounded-2xl bg-white border-2 border-slate-100 p-5 hover:border-amber-300 hover:shadow-md transition-all">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-11 h-11 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-lg">
                  {(customer.name || customer.phone || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 truncate">{customer.name || 'Naam nahi'}</p>
                  {customer.phone && <p className="text-sm text-slate-500 flex items-center gap-1"><Phone size={11} /> {customer.phone}</p>}
                </div>
              </div>
              {customer.address && <p className="text-xs text-slate-500 flex items-start gap-1 mb-3"><MapPin size={12} className="mt-0.5 flex-shrink-0" /> {customer.address}</p>}
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1 text-amber-600 font-semibold"><Gift size={14} /> {customer.loyalty_points || 0} points</span>
                <span className="text-slate-400">History dekho →</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Add customer */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add Customer" size="sm">
        <div className="space-y-4">
          <Input label="Full name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Ahmed Khan" />
          <Input label="Phone number" value={phone} onChange={e => setPhone(e.target.value)} placeholder="03xx-xxxxxxx" />
          <Input label="Address (optional)" value={address} onChange={e => setAddress(e.target.value)} placeholder="Ghar / gali / area" />
          {phone && isValidPhone(phone) && <p className="text-xs text-slate-400">Save hoga: {normalizePhone(phone)}</p>}
          {formError && <p className="text-sm text-red-500">{formError}</p>}
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void addCustomer()} loading={saving} disabled={!phone.trim()}>Save</Button>
          </div>
        </div>
      </Modal>

      {/* Customer detail */}
      <Modal open={!!selected} onClose={() => setSelected(null)} size="xl" title={selected ? (selected.name || selected.phone) : ''}>
        {selected && (
          <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-600">
              <span className="flex items-center gap-1"><Phone size={13} /> {selected.phone}</span>
              {addresses.map(a => <span key={a} className="flex items-center gap-1"><MapPin size={13} /> {a}</span>)}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-500">Total orders</p><p className="text-xl font-bold text-slate-800">{stats.orders}</p></div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><p className="text-xs text-emerald-700">Total kharcha (paid)</p><p className="text-xl font-bold text-emerald-700">{formatMoney(stats.spent, settings)}</p></div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-500">Aakhri order</p><p className="text-sm font-bold text-slate-800 mt-1">{stats.last ? new Date(stats.last).toLocaleDateString('en-GB') : '—'}</p></div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-center justify-between">
                <div><p className="text-xs text-amber-700">Loyalty points</p><p className="text-xl font-bold text-amber-600">{selected.loyalty_points || 0}</p></div>
                <div className="flex flex-col gap-1">
                  <button onClick={() => void addPoints(selected, 10)} className="rounded bg-amber-500 text-white text-xs px-2 py-0.5">+10</button>
                  <button onClick={() => void addPoints(selected, -10)} disabled={(selected.loyalty_points || 0) < 10} className="rounded border border-amber-300 text-amber-700 text-xs px-2 py-0.5 disabled:opacity-30">-10</button>
                </div>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-slate-800 mb-3 flex items-center gap-2"><ShoppingBag size={15} /> Saare orders</h4>
              {historyLoading ? (
                <div className="flex justify-center py-6"><Spinner size={22} /></div>
              ) : history.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-6">Is customer ka abhi koi order nahi.</p>
              ) : (
                <div className="space-y-2">
                  {history.map(({ order, items }) => (
                    <div key={order.id} className={`rounded-xl border p-3 ${order.status === 'cancelled' ? 'border-red-100 bg-red-50/40' : 'border-slate-200 bg-white'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-800">Order #{order.order_number}</span>
                          <span className="text-xs rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">{TYPE_LABEL[order.order_type]}</span>
                          {statusBadge(order.status)}
                          <span className="text-xs text-slate-400">{new Date(order.created_at).toLocaleString('en-GB')}</span>
                        </div>
                        <span className={`font-bold ${order.status === 'cancelled' ? 'text-red-400 line-through' : 'text-slate-800'}`}>{formatMoney(Number(order.total), settings)}</span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-600">{items.map(i => `${i.quantity}x ${itemLabel(i)}`).join(', ') || '—'}</p>
                      {order.delivery_address && <p className="mt-1 text-xs text-slate-400 flex items-center gap-1"><MapPin size={11} /> {order.delivery_address}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
