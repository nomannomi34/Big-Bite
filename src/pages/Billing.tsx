import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike, Calendar, CheckCircle2, CreditCard, History, MapPin, Minus, Package, Phone, Plus,
  Printer, Receipt, Scissors, Search, Utensils, Wallet, X, XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import {
  calculateTotals, cancelOrder, loadMenuData, printKOT, printReceipt, processPayment,
  removeOrderItem, updateOrderItem, updateOrderTotals,
} from '@/lib/orders';
import type {
  Category, Customer, ItemVariation, KhataEntry, MenuItem, Order, OrderItem, OrderType, Payment, PaymentMethod,
  RestaurantTable, Settings,
} from '@/lib/types';
import { addKhataDebit, getCustomerBalance } from '@/lib/khata';
import { upsertCustomer } from '@/lib/customers';
const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'EasyPaisa' },
  { value: 'card', label: 'Card' },
];

const TYPE_LABEL: Record<OrderType, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
const TYPE_ICON: Record<OrderType, typeof Utensils> = { dine_in: Utensils, takeaway: Package, delivery: Bike };
const TYPE_COLOR: Record<OrderType, string> = {
  dine_in: 'bg-blue-100 text-blue-700',
  takeaway: 'bg-purple-100 text-purple-700',
  delivery: 'bg-orange-100 text-orange-700',
};
const QUICK_DISCOUNTS = [50, 100, 200, 500];

type HistoryStatus = 'paid' | 'unpaid' | 'cancelled';
type DiscountMode = 'amount' | 'percent' | 'final';
interface HistoryRow { order: Order; items: OrderItem[]; payments: Payment[]; }
interface PaidToday { id: string; order_type: OrderType; total: number; }
interface JustPaid { order: Order; items: OrderItem[]; payment: Payment; }
interface BillTotals {
  subtotal: number; discount: number; tax: number; serviceCharge: number; total: number;
  discType: 'fixed' | 'percentage' | null; discValue: number;
}

function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function timeLabel(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function itemLabel(item: OrderItem) {
  if (item.variation_name && !item.name.includes(item.variation_name)) return `${item.name} (${item.variation_name})`;
  return item.name;
}

function itemsSummary(items: OrderItem[]) {
  return items.map(i => `${i.quantity}x ${itemLabel(i)}`).join(', ');
}

function locationLines(order: Order, tables: RestaurantTable[]): string[] {
  if (order.order_type === 'dine_in') {
    const table = tables.find(t => t.id === order.table_id);
    return [table?.name || `Table ${table?.table_number ?? ''}`.trim()];
  }
  if (order.order_type === 'takeaway') {
    return [order.customer_name || 'Takeaway customer', order.customer_phone || ''].filter(Boolean);
  }
  const contact = [order.customer_name, order.customer_phone].filter(Boolean).join(' · ');
  return [order.delivery_address || 'Address nahi di gayi', contact].filter(Boolean);
}

function historyStatus(order: Order): HistoryStatus {
  if (order.status === 'paid') return 'paid';
  if (order.status === 'cancelled') return 'cancelled';
  return 'unpaid';
}

function statusBadge(status: HistoryStatus) {
  if (status === 'paid') return <Badge color="green">Paid</Badge>;
  if (status === 'cancelled') return <Badge color="red">Cancelled</Badge>;
  return <Badge color="amber">Unpaid</Badge>;
}

function TypeBadge({ type }: { type: OrderType }) {
  const Icon = TYPE_ICON[type];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${TYPE_COLOR[type]}`}>
      <Icon size={12} /> {TYPE_LABEL[type]}
    </span>
  );
}

export function Billing() {
  const { staff } = useAuth();
  const [tab, setTab] = useState<'open' | 'history'>('open');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tables, setTables] = useState<RestaurantTable[]>([]);

  // Open (unpaid) orders
  const [orders, setOrders] = useState<Order[]>([]);
  const [itemsByOrder, setItemsByOrder] = useState<Record<string, OrderItem[]>>({});
  const [paidToday, setPaidToday] = useState<PaidToday[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('amount');
  const [discountInput, setDiscountInput] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const [justPaid, setJustPaid] = useState<JustPaid | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // Khata States
  const [khataOpen, setKhataOpen] = useState(false);
  const [khataCustomers, setKhataCustomers] = useState<Customer[]>([]);
  const [khataCustomer, setKhataCustomer] = useState<Customer | null>(null);
  const [khataAmountReceived, setKhataAmountReceived] = useState('');
  const [khataMethod, setKhataMethod] = useState<PaymentMethod>('cash');
  const [khataNotes, setKhataNotes] = useState('');
  const [khataError, setKhataError] = useState('');
  const [khataSaving, setKhataSaving] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [khataSuccess, setKhataSuccess] = useState<{ customerName: string; amount: number; received: number } | null>(null);

  // Add item panel
  const [addOpen, setAddOpen] = useState(false);
  const [menuData, setMenuData] = useState<{ items: MenuItem[]; categories: Category[]; variations: ItemVariation[] }>({ items: [], categories: [], variations: [] });
  const [addSearch, setAddSearch] = useState('');
  const [addCategory, setAddCategory] = useState('all');
  const [addToKitchen, setAddToKitchen] = useState(true);
  const [addNote, setAddNote] = useState('');

  // History
  const [historyDate, setHistoryDate] = useState(todayStr);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyKhata, setHistoryKhata] = useState<KhataEntry[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | HistoryStatus>('all');
  const [search, setSearch] = useState('');
  const [detailRow, setDetailRow] = useState<HistoryRow | null>(null);

  const flash = (text: string, isError = false) => { setMessage(text); setMessageError(isError); };

  const load = useCallback(async () => {
    setLoading(true);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [{ data: orderData }, { data: tableData }, restaurantSettings, { data: paidData }] = await Promise.all([
      supabase.from('orders').select('*').in('status', ['open', 'sent', 'preparing', 'ready', 'billed']).order('created_at', { ascending: false }),
      supabase.from('restaurant_tables').select('*'),
      getSettings(),
      supabase.from('orders').select('id, order_type, total').eq('status', 'paid').gte('updated_at', todayStart.toISOString()),
    ]);

    const list = (orderData || []) as Order[];
    const map: Record<string, OrderItem[]> = {};
    if (list.length > 0) {
      const { data: itemData } = await supabase.from('order_items').select('*').in('order_id', list.map(o => o.id)).order('created_at', { ascending: true });
      ((itemData || []) as OrderItem[]).forEach(item => {
        if (!map[item.order_id]) map[item.order_id] = [];
        map[item.order_id].push(item);
      });
    }

    setOrders(list.filter(o => (map[o.id]?.length ?? 0) > 0));
    setItemsByOrder(map);
    setTables((tableData || []) as RestaurantTable[]);
    setSettings(restaurantSettings);
    setPaidToday(((paidData || []) as PaidToday[]).map(p => ({ ...p, total: Number(p.total) })));
    setLoading(false);
  }, []);

  useEffect(() => { if (tab === 'open') void load(); }, [tab, load]);

    const loadHistory = useCallback(async (dateStr: string) => {
    setHistoryLoading(true);
    const start = new Date(`${dateStr}T00:00:00`);
    const end = new Date(`${dateStr}T23:59:59.999`);
    
    // 1. Us din ke saare orders fetch karein
    const { data: orderData } = await supabase.from('orders').select('*')
      .gte('created_at', start.toISOString()).lte('created_at', end.toISOString())
      .order('order_number', { ascending: true });

    const list = (orderData || []) as Order[];
    const ids = list.map(o => o.id);

    // 2. Items, Payments aur KHATA (Udhaar wasooli) teeno fetch karein
    const [{ data: itemData }, { data: payData }, { data: khataData }] = await Promise.all([
      ids.length > 0 ? supabase.from('order_items').select('*').in('order_id', ids).order('created_at', { ascending: true }) : Promise.resolve({ data: [] }),
      ids.length > 0 ? supabase.from('payments').select('*').in('order_id', ids) : Promise.resolve({ data: [] }),
      // Ye line lazmi chalegi chahe order ho ya na ho
      supabase.from('khata_entries').select('*').eq('type', 'credit').gte('created_at', start.toISOString()).lte('created_at', end.toISOString())
    ]);
    
    const items = (itemData || []) as OrderItem[];
    const pays = (payData || []) as Payment[];
    
    // 3. Khata data state mein save karein
    setHistoryKhata((khataData || []) as KhataEntry[]);
    
    // 4. Orders ki rows banayen
    const rows = list
      .map(order => ({
        order,
        items: items.filter(i => i.order_id === order.id),
        payments: pays.filter(p => p.order_id === order.id),
      }))
      .filter(r => r.items.length > 0 || r.order.status === 'paid');
      
    setHistoryRows(rows);
    setHistoryLoading(false);
  }, []);

  useEffect(() => { if (tab === 'history') void loadHistory(historyDate); }, [tab, historyDate, loadHistory]);

  const selected = orders.find(o => o.id === selectedId) || null;
  const selectedItems = useMemo(() => (selected ? itemsByOrder[selected.id] || [] : []), [selected, itemsByOrder]);

  const taxPct = Number(settings?.tax_percent || 0);
  const svcPct = Number(settings?.service_charge_percent || 0);

  // Discount: Rs amount, %, ya "final amount likho" — teeno mode
  const computeTotals = (items: OrderItem[]): BillTotals => {
    const subtotal = items.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
    const n = Number(discountInput);
    let discType: 'fixed' | 'percentage' | null = null;
    let discValue = 0;
    if (discountInput.trim() && !isNaN(n) && n > 0) {
      if (discountMode === 'percent') { discType = 'percentage'; discValue = Math.min(n, 100); }
      else if (discountMode === 'amount') { discType = 'fixed'; discValue = Math.min(n, subtotal); }
      else {
        const factor = 1 + taxPct / 100 + svcPct / 100;
        const d = Math.min(Math.max(subtotal - n / factor, 0), subtotal);
        if (d > 0) { discType = 'fixed'; discValue = Math.round(d * 100) / 100; }
      }
    }
    return { ...calculateTotals(items, taxPct, svcPct, discType, discValue), discType, discValue };
  };

  const totals = useMemo(() => computeTotals(selectedItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedItems, settings, discountMode, discountInput]);

  const summary = useMemo(() => {
    const byType: Record<OrderType, number> = { dine_in: 0, takeaway: 0, delivery: 0 };
    orders.forEach(o => { byType[o.order_type] += 1; });
    paidToday.forEach(o => { byType[o.order_type] += 1; });
    return {
      unpaidCount: orders.length,
      unpaidTotal: orders.reduce((s, o) => s + Number(o.total), 0),
      paidCount: paidToday.length,
      paidTotal: paidToday.reduce((s, o) => s + o.total, 0),
      byType,
    };
  }, [orders, paidToday]);

  const tableNumberOf = (order: Order) => tables.find(t => t.id === order.table_id)?.table_number;

  const selectOrder = (order: Order) => {
    setSelectedId(order.id);
    setJustPaid(null);
    setMessage('');
    if (order.discount_type === 'percentage') {
      setDiscountMode('percent');
      setDiscountInput(Number(order.discount_value) > 0 ? String(Number(order.discount_value)) : '');
    } else {
      setDiscountMode('amount');
      setDiscountInput(Number(order.discount_amount) > 0 ? String(Number(order.discount_amount)) : '');
    }
    setPayMethod('cash');
  };

  const payloadOf = (t: BillTotals) => ({
    subtotal: t.subtotal,
    tax_amount: t.tax,
    service_charge_amount: t.serviceCharge,
    discount_amount: t.discount,
    total: t.total,
    discount_type: t.discType,
    discount_value: t.discValue,
  });

  const withTotals = (order: Order, t: BillTotals = totals): Order => ({
    ...order,
    subtotal: t.subtotal,
    tax_amount: t.tax,
    service_charge_amount: t.serviceCharge,
    discount_amount: t.discount,
    total: t.total,
  });

  const persistTotals = async (order: Order, nextItems: OrderItem[]) => {
    const t = computeTotals(nextItems);
    await updateOrderTotals(order.id, payloadOf(t));
    setOrders(current => current.map(o => o.id === order.id ? withTotals(o, t) : o));
  };

  const setItemsFor = (orderId: string, next: OrderItem[]) =>
    setItemsByOrder(current => ({ ...current, [orderId]: next }));

  // ---------- Bill edit ----------
  const changeQty = async (item: OrderItem, qty: number) => {
    if (!selected || qty < 1) return;
    setBusy(true);
    const ok = await updateOrderItem(item.id, { quantity: qty });
    if (ok) {
      const next = selectedItems.map(i => i.id === item.id ? { ...i, quantity: qty } : i);
      setItemsFor(selected.id, next);
      await persistTotals(selected, next);
    } else flash('Quantity change nahi hui. Dobara try karo.', true);
    setBusy(false);
  };

  const removeItem = async (item: OrderItem) => {
    if (!selected) return;
    if (selectedItems.length <= 1) {
      flash('Aakhri item hata nahi sakte. Poora order khatam karna ho to Cancel Order dabao.', true);
      return;
    }
    setBusy(true);
    const ok = await removeOrderItem(item.id);
    if (ok) {
      const next = selectedItems.filter(i => i.id !== item.id);
      setItemsFor(selected.id, next);
      await persistTotals(selected, next);
      flash('');
    } else flash('Item hata nahi. Dobara try karo.', true);
    setBusy(false);
  };

  const openAdd = async () => {
    setAddOpen(true);
    setAddSearch('');
    setAddCategory('all');
    setAddNote('');
    if (menuData.items.length === 0) setMenuData(await loadMenuData());
  };

  const addItemToBill = async (menuItem: MenuItem, variation: ItemVariation | null) => {
    if (!selected) return;
    setBusy(true);
    const price = variation ? Number(variation.price) : Number(menuItem.price);
    const name = variation ? `${menuItem.name} (${variation.name})` : menuItem.name;
    const kds = addToKitchen ? 'new' : 'served';
    const existing = selectedItems.find(i =>
      i.menu_item_id === menuItem.id && (i.variation_name || null) === (variation?.name || null) && i.kds_status === kds);

    let next: OrderItem[] = selectedItems;
    if (existing) {
      const ok = await updateOrderItem(existing.id, { quantity: existing.quantity + 1 });
      if (ok) next = selectedItems.map(i => i.id === existing.id ? { ...i, quantity: i.quantity + 1 } : i);
    } else {
      const { data, error } = await supabase.from('order_items').insert({
        order_id: selected.id, menu_item_id: menuItem.id, name, price, quantity: 1,
        variation_name: variation?.name || null, notes: '', kds_status: kds,
      }).select().single();
      if (!error && data) next = [...selectedItems, data as OrderItem];
    }

    if (next !== selectedItems) {
      setItemsFor(selected.id, next);
      await persistTotals(selected, next);
      // Kitchen screen par dobara dikhane ke liye
      if (addToKitchen && selected.status === 'ready') {
        await supabase.from('orders').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', selected.id);
        setOrders(current => current.map(o => o.id === selected.id ? { ...o, status: 'sent' } : o));
      }
      setAddNote(`${name} add ho gaya ✓`);
    } else {
      setAddNote('Item add nahi hua. Dobara try karo.');
    }
    setBusy(false);
  };

  const addVisible = menuData.items.filter(i =>
    i.available
    && (addCategory === 'all' || i.category_id === addCategory)
    && (!addSearch.trim() || i.name.toLowerCase().includes(addSearch.trim().toLowerCase())));

  // ---------- Discount / pay ----------
  const applyDiscount = async () => {
    if (!selected) return;
    setBusy(true);
    const ok = await updateOrderTotals(selected.id, payloadOf(totals));
    setBusy(false);
    if (ok) {
      setOrders(current => current.map(o => o.id === selected.id ? withTotals(o) : o));
      flash(totals.discount > 0 ? `Discount lag gaya: ${formatMoney(totals.discount, settings)}` : 'Discount hata diya.');
    } else flash('Discount save nahi hua. Dobara try karo.', true);
  };

  const clearDiscount = () => setDiscountInput('');

  const markPaid = async () => {
    if (!selected) return;
    setBusy(true);
    await updateOrderTotals(selected.id, payloadOf(totals));
    const payment = await processPayment(selected.id, payMethod, totals.total, staff?.id || null, selected.customer_phone);
    setBusy(false);
    if (!payment) { flash('Payment save nahi hui. Dobara try karo.', true); return; }
    setJustPaid({ order: { ...withTotals(selected), status: 'paid' }, items: selectedItems, payment });
    setSelectedId(null);
    setMessage('');
    void load();
  };

  const doCancel = async () => {
    if (!selected || !cancelReason.trim()) return;
    setBusy(true);
    const ok = await cancelOrder(selected.id, cancelReason.trim(), staff?.id || null);
    setBusy(false);
    setCancelOpen(false);
    setCancelReason('');
    if (ok) {
      setSelectedId(null);
      void load();
    } else {
      flash('Order cancel nahi hua. Dobara try karo.', true);
    }
  };
   const openKhata = async () => {
    if (!selected) return;
    setKhataOpen(true);
    setKhataCustomer(null);
    setKhataAmountReceived('');
    setKhataMethod('cash');
    setKhataNotes('');
    setKhataError('');
    setCustomerSearch('');
    if (khataCustomers.length === 0) {
      const { data } = await supabase.from('customers').select('*').order('updated_at', { ascending: false });
      setKhataCustomers((data || []) as Customer[]);
    }
  };

    const submitKhata = async () => {
    if (!selected) return;
    setKhataSaving(true);
    let finalCustomer = khataCustomer;

    // Agar user ne dropdown se select nahi kiya, balke khud type kiya hai
    if (!finalCustomer && customerSearch.trim() !== '') {
      const typed = customerSearch.trim();
      const isPhone = /^\d{10,11}$/.test(typed.replace(/\D/g, ''));

      // Check karein ke kya ye pehle se list mein hai?
      const existing = khataCustomers.find(c => c.phone === typed || (c.name || '').toLowerCase() === typed.toLowerCase());

      if (existing) {
        finalCustomer = existing;
      } else {
        // Naya customer banayen
        const newCust = await upsertCustomer({
          name: isPhone ? '' : typed,
          phone: isPhone ? typed : '03000000000', // Agar sirf naam likha hai to temporary phone
        });
        if (!newCust) {
          setKhataError('Naya customer nahi ban saka. Dobara try karein.');
          setKhataSaving(false);
          return;
        }
        finalCustomer = newCust as unknown as Customer;
      }
    }

    if (!finalCustomer) {
      setKhataError('Customer chuno ya naya naam likho.');
      setKhataSaving(false);
      return;
    }

    const received = Number(khataAmountReceived) || 0;
    if (received < 0) { setKhataError('Amount sahi likho.'); setKhataSaving(false); return; }
    if (received > totals.total) { setKhataError('Total ' + formatMoney(totals.total, settings) + ' hai, is se zyada nahi.'); setKhataSaving(false); return; }
    const khataAmount = Math.round((totals.total - received) * 100) / 100;
    if (khataAmount <= 0) { setKhataError('Poora amount mil gaya — normal Mark as Paid use karo.'); setKhataSaving(false); return; }

    const currentBal = await getCustomerBalance(finalCustomer.id);
    const newBal = currentBal + khataAmount;
    if (finalCustomer.credit_limit && Number(finalCustomer.credit_limit) > 0 && newBal > Number(finalCustomer.credit_limit)) {
      const ok = window.confirm('Warning: Naya baqaya ' + formatMoney(newBal, settings) + ' ho jayega, jo credit limit ' + formatMoney(Number(finalCustomer.credit_limit), settings) + ' se zyada hai. Continue?');
      if (!ok) { setKhataSaving(false); return; }
    }

    await updateOrderTotals(selected.id, payloadOf(totals));

    if (received > 0) {
      const { error: payErr } = await supabase.from('payments').insert({
        order_id: selected.id, method: khataMethod, amount: received, staff_id: staff?.id || null,
      });
      if (payErr) { setKhataSaving(false); setKhataError('Cash save nahi hui: ' + payErr.message); return; }
    }

    const khataEntry = await addKhataDebit({
      customerId: finalCustomer.id, orderId: selected.id, amount: khataAmount,
      notes: 'Order #' + selected.order_number + (received > 0 ? ' (' + formatMoney(received, settings) + ' cash mila)' : '') + (khataNotes ? ' — ' + khataNotes : ''),
      staffId: staff?.id || null,
    });
    if (!khataEntry) { setKhataSaving(false); setKhataError('Khata save nahi hua. Dobara try karo.'); return; }

    await supabase.from('orders').update({ status: 'paid', updated_at: new Date().toISOString() }).eq('id', selected.id);

    const custName = finalCustomer.name || finalCustomer.phone;
    setKhataSaving(false);
    setKhataOpen(false);
    setKhataCustomer(null);
    setSelectedId(null);
    setJustPaid(null);
    setKhataSuccess({ customerName: custName, amount: khataAmount, received });
    void load();
  };
  const printBill = (order: Order, items: OrderItem[], payments: Payment[]) => {
    if (!settings) return;
    printReceipt(order, items, payments, settings, tableNumberOf(order));
  };

  // History derived values
  const filteredRows = useMemo(() => historyRows.filter(r => {
    if (statusFilter !== 'all' && historyStatus(r.order) !== statusFilter) return false;
    if (search.trim() && !String(r.order.order_number).includes(search.trim().replace('#', ''))) return false;
    return true;
  }), [historyRows, statusFilter, search]);

   const historyTotals = useMemo(() => {
    let paid = 0, unpaid = 0, cancelled = 0, cash = 0, online = 0, sales = 0;
    
    historyRows.forEach(r => {
      const s = historyStatus(r.order);
      if (s === 'paid') { paid += 1; sales += Number(r.order.total); }
      else if (s === 'cancelled') cancelled += 1;
      else unpaid += 1;
      
      r.payments.forEach(p => {
        if (p.method === 'cash') cash += Number(p.amount);
        else online += Number(p.amount);
      });
    });

    historyKhata.forEach(k => {
      if (k.method === 'cash' || !k.method) cash += Number(k.amount);
      else online += Number(k.amount);
    });

    return { paid, unpaid, cancelled, cash, online, sales };
  }, [historyRows, historyKhata]);

  if (loading && tab === 'open' && orders.length === 0 && !settings) {
    return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;
  }

  const modeButton = (mode: DiscountMode, label: string) => (
    <button
      onClick={() => { setDiscountMode(mode); setDiscountInput(''); }}
      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${discountMode === mode ? 'bg-amber-500 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
    >{label}</button>
  );

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Billing & Payment"
        subtitle="Orders ka bill banao, payment lo, aur history dekho"
        action={tab === 'open' ? <Button variant="outline" onClick={() => void load()}>Refresh</Button> : undefined}
      />

      <div className="flex gap-2 mb-5">
        <button onClick={() => setTab('open')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'open' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
          <Receipt size={14} /> Open Orders {orders.length > 0 && <span className="rounded-full bg-amber-500 text-white text-xs px-2">{orders.length}</span>}
        </button>
        <button onClick={() => setTab('history')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'history' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
          <History size={14} /> Order History
        </button>
      </div>

      {tab === 'open' ? (
        <div className="grid grid-cols-1 xl:grid-cols-[420px_minmax(0,1fr)] gap-6 items-start">
          {/* LEFT: unpaid orders */}
          <div className="space-y-3">
            {orders.length === 0 ? (
              <Card><EmptyState icon={Receipt} title="Koi unpaid order nahi" message="Naye orders yahan aayenge." /></Card>
            ) : orders.map(order => {
              const items = itemsByOrder[order.id] || [];
              const isSelected = selectedId === order.id;
              return (
                <button
                  key={order.id}
                  onClick={() => selectOrder(order)}
                  className={`w-full text-left rounded-2xl border-2 bg-white p-4 transition-all ${isSelected ? 'border-amber-500 shadow-md' : 'border-slate-200 hover:border-amber-300 hover:shadow-sm'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-bold text-slate-800">Order #{order.order_number}</span>
                      <TypeBadge type={order.order_type} />
                    </div>
                    <Badge color="amber">Unpaid</Badge>
                  </div>
                  <p className="mt-2 text-sm text-slate-600 line-clamp-3">{itemsSummary(items)}</p>
                  <div className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
                    <MapPin size={12} className="mt-0.5 flex-shrink-0" />
                    <span>{locationLines(order, tables).join(' · ')}</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-xs text-slate-400">{timeLabel(order.created_at)}</span>
                    <span className="text-base font-bold text-amber-600">{formatMoney(Number(order.total), settings)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* RIGHT: bill or summary */}
          <div className="space-y-4">
            {selected ? (
              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <h3 className="text-xl font-bold text-slate-800">Order #{selected.order_number}</h3>
                      <TypeBadge type={selected.order_type} />
                    </div>
                    <Badge color="amber">Unpaid</Badge>
                  </div>
                  <div className="mt-2 space-y-1 text-sm text-slate-600">
                    {locationLines(selected, tables).map((line, i) => (
                      <p key={i} className="flex items-center gap-1.5">
                        {i === 0 ? <MapPin size={13} className="text-slate-400" /> : <Phone size={13} className="text-slate-400" />}
                        {line}
                      </p>
                    ))}
                    <p className="text-xs text-slate-400">{new Date(selected.created_at).toLocaleString('en-GB')}</p>
                  </div>
                </div>

                {/* Editable items */}
                <div className="px-5 py-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-slate-700">Items</span>
                    <Button variant="outline" size="sm" onClick={() => void openAdd()}><Plus size={14} /> Add Item</Button>
                  </div>
                  <div className="space-y-2">
                    {selectedItems.map(item => (
                      <div key={item.id} className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-800 leading-tight">{itemLabel(item)}</p>
                          <p className="text-xs text-slate-500">{formatMoney(Number(item.price), settings)} each</p>
                        </div>
                        <div className="flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-1 flex-shrink-0">
                          <button disabled={busy || item.quantity <= 1} onClick={() => void changeQty(item, item.quantity - 1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><Minus size={13} /></button>
                          <span className="w-6 text-center text-sm font-semibold">{item.quantity}</span>
                          <button disabled={busy} onClick={() => void changeQty(item, item.quantity + 1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><Plus size={13} /></button>
                        </div>
                        <span className="w-20 text-right text-sm font-semibold text-slate-800 flex-shrink-0">{formatMoney(Number(item.price) * item.quantity, settings)}</span>
                        <button disabled={busy} onClick={() => void removeItem(item)} className="text-slate-300 hover:text-red-500 flex-shrink-0 disabled:opacity-30" title="Item hatao"><X size={16} /></button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Discount */}
                <div className="border-t border-slate-100 px-5 py-4 space-y-3">
                  <span className="text-sm font-semibold text-slate-700">Discount</span>
                  <div className="flex gap-2">
                    {modeButton('amount', 'Rs amount')}
                    {modeButton('percent', 'Percent %')}
                    {modeButton('final', 'Final amount')}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      value={discountInput}
                      onChange={e => setDiscountInput(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      placeholder={discountMode === 'percent' ? 'Kitne % discount?' : discountMode === 'final' ? 'Customer se kitne paise lene hain?' : 'Kitne Rs discount?'}
                    />
                    <Button variant="outline" size="sm" onClick={() => void applyDiscount()} loading={busy}><Scissors size={14} /> Apply</Button>
                    {discountInput && <Button variant="ghost" size="sm" onClick={clearDiscount}>Clear</Button>}
                  </div>
                  {discountMode === 'amount' && (
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_DISCOUNTS.map(n => (
                        <button key={n} onClick={() => setDiscountInput(String(n))} className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-500 hover:text-white transition-all active:scale-95">Rs {n}</button>
                      ))}
                    </div>
                  )}
                  {discountMode === 'final' && (
                    <p className="text-xs text-slate-500">
                      Jitne paise customer se lene hain wo likho, discount khud ban jayega.
                      {discountInput && totals.discount === 0 && <span className="text-amber-600"> Ye amount bill se kam nahi hai, is liye koi discount nahi bana.</span>}
                    </p>
                  )}
                  {totals.discount > 0 && (
                    <p className="text-sm font-semibold text-emerald-600">Discount: {formatMoney(totals.discount, settings)}</p>
                  )}
                </div>

                <div className="border-t border-slate-100 px-5 py-4 space-y-2 text-sm">
                  <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{formatMoney(totals.subtotal, settings)}</span></div>
                  {totals.discount > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>- {formatMoney(totals.discount, settings)}</span></div>}
                  <div className="flex justify-between text-slate-500"><span>Tax</span><span>{formatMoney(totals.tax, settings)}</span></div>
                  <div className="flex justify-between text-slate-500"><span>Service charge</span><span>{formatMoney(totals.serviceCharge, settings)}</span></div>
                  <div className="flex justify-between border-t border-slate-100 pt-3 text-xl font-bold text-slate-800"><span>Total</span><span>{formatMoney(totals.total, settings)}</span></div>
                </div>

                {message && <p className={`px-5 pb-2 text-sm ${messageError ? 'text-red-500' : 'text-emerald-600'}`}>{message}</p>}

                <div className="border-t border-slate-100 px-5 py-4 space-y-3">
                                    <div className="flex items-end gap-3 flex-wrap">
                    <Select label="Payment method" options={PAYMENT_OPTIONS} value={payMethod} onChange={e => setPayMethod(e.target.value as PaymentMethod)} className="flex-1 min-w-[140px]" />
                    <Button size="lg" onClick={() => void markPaid()} loading={busy}><CheckCircle2 size={16} /> Mark as Paid</Button>
                    <Button size="lg" variant="outline" onClick={() => void openKhata()} disabled={busy}><Wallet size={16} /> Khata par Bill</Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => printBill(withTotals(selected), selectedItems, [])}><Printer size={14} /> Print Receipt</Button>
                    <Button variant="outline" size="sm" onClick={() => printKOT(selected, selectedItems, tableNumberOf(selected))}><Printer size={14} /> Reprint KOT</Button>
                    <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}><XCircle size={14} /> Cancel Order</Button>
                  </div>
                  <p className="text-xs text-slate-400">Receipt print karna zaroori nahi — Mark as Paid alag se kaam karta hai.</p>
                </div>
              </Card>
            ) : (
              <>
                                {khataSuccess && (
                  <Card className="p-5 border-2 border-amber-300 bg-amber-50">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3">
                        <Wallet size={28} className="text-amber-600" />
                        <div>
                          <p className="font-bold text-amber-800">Khata saved</p>
                          <p className="text-sm text-amber-700">
                            {formatMoney(khataSuccess.amount, settings)} — {khataSuccess.customerName} par likha gaya
                            {khataSuccess.received > 0 && ' · ' + formatMoney(khataSuccess.received, settings) + ' cash mila'}
                          </p>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => setKhataSuccess(null)}>Close</Button>
                    </div>
                  </Card>
                )}

                {justPaid && (
                  <Card className="p-5 border-2 border-emerald-300 bg-emerald-50">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 size={28} className="text-emerald-600" />
                        <div>
                          <p className="font-bold text-emerald-800">Order #{justPaid.order.order_number} paid ho gaya</p>
                          <p className="text-sm text-emerald-700">{formatMoney(Number(justPaid.order.total), settings)} · {justPaid.payment.method.toUpperCase()}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => printBill(justPaid.order, justPaid.items, [justPaid.payment])}><Printer size={14} /> Print Receipt</Button>
                        <Button variant="ghost" size="sm" onClick={() => setJustPaid(null)}>Close</Button>
                      </div>
                    </div>
                  </Card>
                )}

                <Card className="p-5">
                  <h3 className="font-semibold text-slate-800 mb-1">Aaj ka bill summary</h3>
                  <p className="text-sm text-slate-500 mb-4">Koi order select karo to uska poora bill yahan khulega.</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                      <p className="text-xs text-amber-700">Unpaid orders</p>
                      <p className="text-2xl font-bold text-amber-700">{summary.unpaidCount}</p>
                      <p className="text-sm font-semibold text-amber-700">{formatMoney(summary.unpaidTotal, settings)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                      <p className="text-xs text-emerald-700">Paid orders (aaj)</p>
                      <p className="text-2xl font-bold text-emerald-700">{summary.paidCount}</p>
                      <p className="text-sm font-semibold text-emerald-700">{formatMoney(summary.paidTotal, settings)}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    {(['dine_in', 'takeaway', 'delivery'] as OrderType[]).map(type => {
                      const Icon = TYPE_ICON[type];
                      return (
                        <div key={type} className="rounded-xl border border-slate-200 p-3 text-center">
                          <Icon size={18} className="mx-auto text-slate-400" />
                          <p className="text-xl font-bold text-slate-800 mt-1">{summary.byType[type]}</p>
                          <p className="text-xs text-slate-500">{TYPE_LABEL[type]}</p>
                        </div>
                      );
                    })}
                  </div>
                </Card>

                {orders.length > 0 && !justPaid && (
                  <Card><EmptyState icon={CreditCard} title="Order select karo" message="Left side se koi order chuno aur bill banao." /></Card>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Calendar size={16} className="text-slate-400" />
              <input type="date" value={historyDate} onChange={e => setHistoryDate(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-3 py-2" />
            </div>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Order number" className="text-sm border border-slate-300 rounded-lg pl-8 pr-3 py-2 w-40" />
            </div>
            <div className="flex gap-1.5">
              {(['all', 'paid', 'unpaid', 'cancelled'] as const).map(s => (
                <button key={s} onClick={() => setStatusFilter(s)} className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${statusFilter === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{s}</button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
            <Card className="p-4"><p className="text-xs text-slate-500">Total sales</p><p className="text-lg font-bold text-emerald-600">{formatMoney(historyTotals.sales, settings)}</p></Card>
            <Card className="p-4"><p className="text-xs text-slate-500">Cash</p><p className="text-lg font-bold text-slate-800">{formatMoney(historyTotals.cash, settings)}</p></Card>
            <Card className="p-4"><p className="text-xs text-slate-500">Online / Card</p><p className="text-lg font-bold text-slate-800">{formatMoney(historyTotals.online, settings)}</p></Card>
            <Card className="p-4"><p className="text-xs text-slate-500">Paid / Unpaid</p><p className="text-lg font-bold text-slate-800">{historyTotals.paid} / {historyTotals.unpaid}</p></Card>
            <Card className="p-4"><p className="text-xs text-slate-500">Cancelled</p><p className="text-lg font-bold text-red-500">{historyTotals.cancelled}</p></Card>
          </div>

          <Card className="overflow-hidden">
            {historyLoading ? (
              <div className="p-10 flex justify-center"><Spinner size={28} /></div>
                        ) : filteredRows.length === 0 && historyKhata.length === 0 ? (
              <EmptyState icon={History} title="Is date par koi order nahi" message="Doosri date choose karo ya filter hatao." />
            ) : filteredRows.length === 0 && historyKhata.length > 0 ? (
              <div className="p-8 text-center text-slate-500">
                <p className="font-semibold text-slate-700 mb-2">Is din koi naya order nahi hua.</p>
                <p className="text-sm">Lekin is din <strong>Rs {historyKhata.reduce((s, k) => s + Number(k.amount), 0)}</strong> ki Khata wasooli hui hai. Jo upar Cash mein shamil hai.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[900px]">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium">Order #</th>
                      <th className="text-left px-4 py-3 font-medium">Type</th>
                      <th className="text-left px-4 py-3 font-medium">Location</th>
                      <th className="text-left px-4 py-3 font-medium">Items</th>
                      <th className="text-left px-4 py-3 font-medium">Time</th>
                      <th className="text-left px-4 py-3 font-medium">Payment</th>
                      <th className="text-left px-4 py-3 font-medium">Status</th>
                      <th className="text-right px-4 py-3 font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map(row => {
                      const status = historyStatus(row.order);
                      return (
                        <tr key={row.order.id} onClick={() => setDetailRow(row)} className="cursor-pointer hover:bg-amber-50/50 align-top">
                          <td className="px-4 py-3 font-bold text-slate-800">#{row.order.order_number}</td>
                          <td className="px-4 py-3"><TypeBadge type={row.order.order_type} /></td>
                          <td className="px-4 py-3 text-slate-600">{locationLines(row.order, tables).join(' · ')}</td>
                          <td className="px-4 py-3 text-slate-600 max-w-[280px]">{itemsSummary(row.items)}</td>
                          <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{timeLabel(row.order.created_at)}</td>
                          <td className="px-4 py-3 uppercase text-slate-600">{row.payments.map(p => p.method).join(', ') || '—'}</td>
                          <td className="px-4 py-3">{statusBadge(status)}</td>
                          <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${status === 'cancelled' ? 'text-red-400 line-through' : 'text-slate-800'}`}>{formatMoney(Number(row.order.total), settings)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Add item to bill */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} size="xl" title={selected ? `Order #${selected.order_number} mein item add karo` : 'Item add karo'}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={addSearch} onChange={e => setAddSearch(e.target.value)} placeholder="Search karo — pizza, burger, pepsi..." className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm" />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
              <input type="checkbox" checked={addToKitchen} onChange={e => setAddToKitchen(e.target.checked)} className="w-4 h-4 accent-amber-500" />
              Kitchen ko bhejo
            </label>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button onClick={() => setAddCategory('all')} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${addCategory === 'all' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>All</button>
            {menuData.categories.filter(c => c.active).map(c => (
              <button key={c.id} onClick={() => setAddCategory(c.id)} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${addCategory === c.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>{c.name}</button>
            ))}
          </div>

          <div className="max-h-[50vh] overflow-y-auto grid grid-cols-2 md:grid-cols-3 gap-3 pr-1">
            {addVisible.length === 0 ? (
              <p className="col-span-full p-4 text-sm text-slate-400">Koi item nahi mila.</p>
            ) : addVisible.map(item => {
              const vars = menuData.variations.filter(v => v.menu_item_id === item.id);
              return (
                <div key={item.id} className="rounded-xl border-2 border-slate-200 bg-white p-3 hover:border-amber-300 transition-all">
                  <p className="font-semibold text-slate-800 text-sm">{item.name}</p>
                  {vars.length === 0 ? (
                    <button disabled={busy} onClick={() => void addItemToBill(item, null)} className="mt-2 w-full rounded-lg border-2 border-amber-200 bg-amber-50 px-2 py-2 text-sm font-bold text-amber-700 hover:bg-amber-500 hover:border-amber-500 hover:text-white transition-all active:scale-95 disabled:opacity-50">
                      <Plus size={13} className="inline -mt-0.5" /> {formatMoney(Number(item.price), settings)}
                    </button>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {vars.map(v => (
                        <button key={v.id} disabled={busy} onClick={() => void addItemToBill(item, v)} className="flex-1 min-w-[64px] rounded-lg border-2 border-amber-200 bg-amber-50 px-2 py-1.5 text-center hover:bg-amber-500 hover:border-amber-500 hover:text-white transition-all active:scale-95 disabled:opacity-50">
                          <span className="block text-xs font-bold text-slate-700">{v.name}</span>
                          <span className="block text-sm font-black text-amber-600">{formatMoney(Number(v.price), settings)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <p className="text-sm font-medium text-emerald-600">{addNote}</p>
            <Button onClick={() => setAddOpen(false)}>Done</Button>
          </div>
        </div>
      </Modal>

      {/* History detail */}
      <Modal open={!!detailRow} onClose={() => setDetailRow(null)} title={detailRow ? `Order #${detailRow.order.order_number}` : ''}>
        {detailRow && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              <TypeBadge type={detailRow.order.order_type} />
              {statusBadge(historyStatus(detailRow.order))}
              <span className="text-xs text-slate-400">{new Date(detailRow.order.created_at).toLocaleString('en-GB')}</span>
            </div>
            <div className="text-sm text-slate-600 space-y-1">
              {locationLines(detailRow.order, tables).map((line, i) => <p key={i}>{line}</p>)}
            </div>
            <div className="space-y-2 border-t border-slate-100 pt-3">
              {detailRow.items.map(item => (
                <div key={item.id} className="flex justify-between gap-3 text-sm">
                  <span className="text-slate-700">{item.quantity}x {itemLabel(item)}</span>
                  <span className="font-medium text-slate-800 whitespace-nowrap">{formatMoney(Number(item.price) * item.quantity, settings)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{formatMoney(Number(detailRow.order.subtotal), settings)}</span></div>
              {Number(detailRow.order.discount_amount) > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>- {formatMoney(Number(detailRow.order.discount_amount), settings)}</span></div>}
              <div className="flex justify-between text-slate-500"><span>Tax</span><span>{formatMoney(Number(detailRow.order.tax_amount), settings)}</span></div>
              <div className="flex justify-between text-slate-500"><span>Service charge</span><span>{formatMoney(Number(detailRow.order.service_charge_amount), settings)}</span></div>
              <div className="flex justify-between border-t border-slate-100 pt-2 text-lg font-bold text-slate-800"><span>Total</span><span>{formatMoney(Number(detailRow.order.total), settings)}</span></div>
            </div>
            {detailRow.payments.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {detailRow.payments.map(p => (
                  <span key={p.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase text-slate-700">{p.method}: {formatMoney(Number(p.amount), settings)}</span>
                ))}
              </div>
            )}
            {detailRow.order.status === 'paid' && (
              <Button variant="outline" size="sm" onClick={() => printBill(detailRow.order, detailRow.items, detailRow.payments)}><Printer size={14} /> Reprint Receipt</Button>
            )}
          </div>
        )}
      </Modal>

      {/* Cancel modal */}
            <Modal open={khataOpen} onClose={() => setKhataOpen(false)} title={selected ? 'Khata — Order #' + selected.order_number : 'Khata'} size="md">
        {selected && (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-amber-700">Bill Total</p>
                <p className="text-lg font-bold text-amber-800">{formatMoney(totals.total, settings)}</p>
              </div>
              <div>
                <p className="text-xs text-amber-700">Khata par jayega</p>
                <p className="text-lg font-bold text-amber-800">{formatMoney(Math.max(0, totals.total - (Number(khataAmountReceived) || 0)), settings)}</p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Customer</label>
              {khataCustomer ? (
                <div className="flex items-center justify-between rounded-lg border border-slate-300 px-3 py-2">
                  <div>
                    <p className="font-medium text-slate-800">{khataCustomer.name || 'Naam nahi'}</p>
                    <p className="text-xs text-slate-500">{khataCustomer.phone}</p>
                  </div>
                  <button onClick={() => setKhataCustomer(null)} className="text-slate-400 hover:text-red-500"><X size={16} /></button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={customerSearch}
                      onChange={e => setCustomerSearch(e.target.value)}
                      placeholder="Naam ya phone se dhoondo..."
                      className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                    />
                  </div>
                  {customerSearch && (
                    <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                      {khataCustomers
                        .filter(c => {
                          const q = customerSearch.toLowerCase();
                          const d = customerSearch.replace(/\D/g, '');
                          return (c.name || '').toLowerCase().includes(q) || (d.length >= 3 && (c.phone || '').includes(d));
                        })
                        .slice(0, 20)
                        .map(c => (
                          <button
                            key={c.id}
                            onClick={() => { setKhataCustomer(c); setCustomerSearch(''); }}
                            className="w-full text-left px-3 py-2 hover:bg-amber-50 text-sm"
                          >
                            <p className="font-medium text-slate-800">{c.name || 'Naam nahi'}</p>
                            <p className="text-xs text-slate-500">{c.phone}</p>
                          </button>
                        ))}
                    </div>
                  )}
                  {!customerSearch && <p className="text-xs text-slate-400 mt-1">Customer ka naam ya phone likho. Nahi mila? Pehle Customers page se add karo.</p>}
                </>
              )}
            </div>

            <Input label="Abhi kitne paise mile? (0 = poora khata)" type="number" value={khataAmountReceived} onChange={e => setKhataAmountReceived(e.target.value)} placeholder="0" />
            <Select label="Cash/Online method" options={PAYMENT_OPTIONS} value={khataMethod} onChange={e => setKhataMethod(e.target.value as PaymentMethod)} />
            <Input label="Notes (optional)" value={khataNotes} onChange={e => setKhataNotes(e.target.value)} placeholder="e.g. aadha cash aadha udhaar" />

            {khataError && <p className="text-sm text-red-500">{khataError}</p>}

            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setKhataOpen(false)}>Cancel</Button>
              <Button onClick={() => void submitKhata()} loading={khataSaving} disabled={!khataCustomer}>Save Khata</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Cancel modal */}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Order" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Cancel karne ki wajah likho. Ye record ho jayegi.</p>
          <textarea
            value={cancelReason}
            onChange={e => setCancelReason(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="e.g. Customer chala gaya, ghalat order..."
          />
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={() => setCancelOpen(false)}>Wapis</Button>
            <Button variant="danger" onClick={() => void doCancel()} loading={busy} disabled={!cancelReason.trim()}>Cancel Order</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
