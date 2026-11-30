import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike, Image as ImageIcon, MapPin, Minus, Package, Pencil, Plus, Search, Send,
  ShoppingBag, Tag, UserCheck, Utensils, X,
} from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Button, Card, EmptyState, Modal, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import {
  addOrderItem, calculateTotals, createOrder, getOrderItems,
  loadMenuData, removeOrderItem, sendOrderToKitchen,
  updateOrderItem, updateOrderTotals,
} from '@/lib/orders';
import {
  findCustomerByPhone, getCustomerAddresses, isValidPhone, normalizePhone,
  searchCustomers, upsertCustomer, type CustomerRecord,
} from '@/lib/customers';
import type {
  Category, Deal, DealCustomization, DealItem, ItemVariation,
  MenuItem, Order, OrderItem, OrderType, RestaurantTable, Settings,
} from '@/lib/types';

interface MenuData { items: MenuItem[]; categories: Category[]; variations: ItemVariation[]; }
interface ExtraLine { key: string; item: MenuItem; variation: ItemVariation | null; quantity: number; }
interface CartLine { id: string; name: string; price: number; qty: number; isDeal?: boolean; }
type DealTarget =
  | { mode: 'draft-new' }
  | { mode: 'draft-edit'; index: number }
  | { mode: 'order-new' }
  | { mode: 'order-edit'; itemId: string };

const TYPE_LABEL: Record<OrderType, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
const TYPE_ICON: Record<OrderType, typeof Utensils> = { dine_in: Utensils, takeaway: Package, delivery: Bike };
const EXTRA_PREFIX = 'extra:';

const isExtra = (c: DealCustomization) => c.deal_item_id.startsWith(EXTRA_PREFIX);

function buildDealName(deal: Deal, customization: DealCustomization[]) {
  const opts = customization.filter(c => !isExtra(c))
    .map(c => `${c.item_name}${c.selected_option ? `: ${c.selected_option}` : ''}`).join(', ');
  const extras = customization.filter(isExtra)
    .map(c => `${c.selected_option.replace('x', '')}x ${c.item_name}`).join(', ');
  return `Deal #${deal.deal_number}${deal.name ? ` - ${deal.name}` : ''}${opts ? ` (${opts})` : ''}${extras ? ` + Extra: ${extras}` : ''}`;
}

export function Orders() {
  const { staff } = useAuth();
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [menu, setMenu] = useState<MenuData>({ items: [], categories: [], variations: [] });
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealItems, setDealItems] = useState<DealItem[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [categoryId, setCategoryId] = useState('all');
  const [menuTab, setMenuTab] = useState<'menu' | 'deals'>('menu');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  // Draft order
  const [draftItems, setDraftItems] = useState<{ item: MenuItem; quantity: number; variation?: ItemVariation }[]>([]);
  const [draftDeals, setDraftDeals] = useState<{ deal: Deal; customization: DealCustomization[]; extraCharge: number }[]>([]);
  const [draftMode, setDraftMode] = useState(false);
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  // Customer autocomplete
  const [suggestField, setSuggestField] = useState<'name' | 'phone' | null>(null);
  const [suggestions, setSuggestions] = useState<CustomerRecord[]>([]);
  const [knownCustomer, setKnownCustomer] = useState<CustomerRecord | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]);

  // Deal customization modal
  const [customizeDeal, setCustomizeDeal] = useState<Deal | null>(null);
  const [dealTarget, setDealTarget] = useState<DealTarget>({ mode: 'draft-new' });
  const [customizeSelections, setCustomizeSelections] = useState<Record<string, { option: string; extra: number }>>({});
  const [customizeExtras, setCustomizeExtras] = useState<ExtraLine[]>([]);
  const [dealSearch, setDealSearch] = useState('');

  const flash = (text: string, isError = false) => { setMessage(text); setMessageError(isError); };

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: tableData }, { data: orderData }, menuData, restaurantSettings, { data: dealsData }, { data: dealItemsData }] = await Promise.all([
      supabase.from('restaurant_tables').select('*').order('table_number'),
      supabase.from('orders').select('*').in('status', ['open', 'sent', 'preparing', 'ready']).order('created_at', { ascending: false }),
      loadMenuData(),
      getSettings(),
      supabase.from('deals').select('*').eq('available', true).order('deal_number'),
      supabase.from('deal_items').select('*').order('display_order'),
    ]);
    setTables((tableData || []) as RestaurantTable[]);
    setActiveOrders((orderData || []) as Order[]);
    setMenu(menuData);
    setSettings(restaurantSettings);
    setDeals((dealsData || []) as Deal[]);
    setDealItems((dealItemsData || []) as DealItem[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selectedOrder = useMemo(() => activeOrders.find(o => o.id === selectedOrderId) || null, [activeOrders, selectedOrderId]);
  const freeTables = tables.filter(t => t.status === 'free');

  const loadItems = useCallback(async (orderId: string | null) => {
    if (!orderId) { setItems([]); return; }
    setItems(await getOrderItems(orderId));
    setMessage('');
  }, []);
  useEffect(() => { void loadItems(selectedOrderId); }, [loadItems, selectedOrderId]);

  // Customer suggestions (debounced)
  const suggestQuery = suggestField === 'name' ? customerName : suggestField === 'phone' ? customerPhone : '';
  useEffect(() => {
    if (!suggestField) { setSuggestions([]); return; }
    const t = setTimeout(async () => { setSuggestions(await searchCustomers(suggestQuery)); }, 250);
    return () => clearTimeout(t);
  }, [suggestField, suggestQuery]);

  const tableForOrder = (order: Order) => tables.find(t => t.id === order.table_id);
  const visibleItems = useMemo(() => menu.items.filter(item => item.available && (categoryId === 'all' || item.category_id === categoryId)), [categoryId, menu.items]);
  const getDealItems = (dealId: string) => dealItems.filter(i => i.deal_id === dealId);
  const getVariations = (itemId: string) => menu.variations.filter(v => v.menu_item_id === itemId);

  const totals = useMemo(() => calculateTotals(items, Number(settings?.tax_percent || 0), Number(settings?.service_charge_percent || 0), null, 0), [items, settings]);

  const draftTotals = useMemo(() => {
    const menuSubtotal = draftItems.reduce((s, d) => s + Number(d.variation ? d.variation.price : d.item.price) * d.quantity, 0);
    const dealSubtotal = draftDeals.reduce((s, d) => s + d.deal.base_price + d.extraCharge, 0);
    const subtotal = menuSubtotal + dealSubtotal;
    const tax = subtotal * (Number(settings?.tax_percent || 0) / 100);
    const service = subtotal * (Number(settings?.service_charge_percent || 0) / 100);
    return { subtotal, tax, service, total: subtotal + tax + service };
  }, [draftItems, draftDeals, settings]);

  const startNewOrder = () => {
    setDraftMode(true); setSelectedOrderId(null);
    setDraftItems([]); setDraftDeals([]);
    setOrderType('dine_in'); setSelectedTableId(freeTables[0]?.id || '');
    setCustomerName(''); setCustomerPhone(''); setDeliveryAddress('');
    setKnownCustomer(null); setAddresses([]); setSuggestions([]); setSuggestField(null);
    setMessage(''); setCategoryId('all'); setMenuTab('menu');
  };

  const cancelDraft = () => { setDraftMode(false); setDraftItems([]); setDraftDeals([]); };

  // ---------- Customer helpers ----------
  const pickCustomer = async (c: CustomerRecord, keepTypedName = false) => {
    setKnownCustomer(c);
    setCustomerPhone(c.phone);
    if (!keepTypedName || !customerName.trim()) setCustomerName(c.name || '');
    setSuggestions([]);
    setSuggestField(null);
    const list = await getCustomerAddresses(c.phone, c.address);
    setAddresses(list);
    if (orderType === 'delivery' && list[0]) setDeliveryAddress(list[0]);
  };

  const lookupByPhone = async () => {
    if (knownCustomer || !isValidPhone(customerPhone)) return;
    const c = await findCustomerByPhone(customerPhone);
    if (c) await pickCustomer(c, true);
  };

  const changeOrderType = (type: OrderType) => {
    setOrderType(type);
    if (type === 'delivery' && !deliveryAddress.trim() && addresses[0]) setDeliveryAddress(addresses[0]);
  };

  const renderSuggestions = () => (
    <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
      {suggestions.map(c => (
        <button
          key={c.id}
          onMouseDown={e => { e.preventDefault(); void pickCustomer(c); }}
          className="w-full text-left px-3 py-2 hover:bg-amber-50 border-b border-slate-100 last:border-0"
        >
          <span className="block text-sm font-semibold text-slate-800">{c.name || 'Naam nahi'}</span>
          <span className="block text-xs text-slate-500">{c.phone}{c.visits ? ` · ${c.visits} visits` : ''}</span>
        </button>
      ))}
    </div>
  );

  // ---------- Menu items ----------
  const handleMenuItemClick = (menuItem: MenuItem, forDraft: boolean) => {
    const variations = getVariations(menuItem.id);
    if (variations.length === 0) {
      if (forDraft) addDraftItem(menuItem, null);
      else void addItemToOrder(menuItem, null);
    }
  };

  const addDraftItem = (menuItem: MenuItem, variation: ItemVariation | null) => {
    setDraftItems(current => {
      const match = (d: { item: MenuItem; variation?: ItemVariation }) =>
        variation ? d.item.id === menuItem.id && d.variation?.id === variation.id : d.item.id === menuItem.id && !d.variation;
      if (current.some(match)) return current.map(d => match(d) ? { ...d, quantity: d.quantity + 1 } : d);
      return [...current, { item: menuItem, quantity: 1, variation: variation || undefined }];
    });
  };

  const draftKey = (d: { item: MenuItem; variation?: ItemVariation }) => d.variation ? `${d.item.id}-${d.variation.id}` : d.item.id;

  const changeDraftQty = (key: string, qty: number) => {
    if (qty <= 0) setDraftItems(c => c.filter(d => draftKey(d) !== key));
    else setDraftItems(c => c.map(d => draftKey(d) === key ? { ...d, quantity: qty } : d));
  };

  // ---------- Deals ----------
  const extrasToCustomization = (extras: ExtraLine[]): DealCustomization[] => extras.map(e => ({
    deal_item_id: `${EXTRA_PREFIX}${e.item.id}:${e.variation?.id ?? '-'}`,
    item_name: e.variation ? `${e.item.name} (${e.variation.name})` : e.item.name,
    selected_option: `x${e.quantity}`,
    extra_price: Number(e.variation ? e.variation.price : e.item.price) * e.quantity,
  }));

  const customizationToExtras = (customization: DealCustomization[]): ExtraLine[] => {
    const lines: ExtraLine[] = [];
    customization.filter(isExtra).forEach(c => {
      const [, itemId, varId] = c.deal_item_id.split(':');
      const item = menu.items.find(i => i.id === itemId);
      if (!item) return;
      const variation = varId && varId !== '-' ? menu.variations.find(v => v.id === varId) || null : null;
      lines.push({ key: `${item.id}:${variation?.id ?? '-'}`, item, variation, quantity: parseInt(c.selected_option.replace('x', ''), 10) || 1 });
    });
    return lines;
  };

  const openDealModal = (deal: Deal, target: DealTarget, existing?: DealCustomization[]) => {
    const defaults: Record<string, { option: string; extra: number }> = {};
    getDealItems(deal.id).forEach(item => {
      const saved = existing?.find(c => c.deal_item_id === item.id);
      defaults[item.id] = saved ? { option: saved.selected_option, extra: saved.extra_price } : { option: item.default_option, extra: 0 };
    });
    setCustomizeSelections(defaults);
    setCustomizeExtras(existing ? customizationToExtras(existing) : []);
    setDealSearch('');
    setDealTarget(target);
    setCustomizeDeal(deal);
  };

  const handleDealClick = (deal: Deal, forDraft: boolean) => {
    const dItems = getDealItems(deal.id);
    const hasChangeable = dItems.some(i => i.is_changeable && i.options && (i.options as unknown[]).length > 0);
    if (hasChangeable) {
      openDealModal(deal, forDraft ? { mode: 'draft-new' } : { mode: 'order-new' });
      return;
    }
    const customization: DealCustomization[] = dItems.map(item => ({
      deal_item_id: item.id, item_name: item.item_name, selected_option: item.default_option, extra_price: 0,
    }));
    if (forDraft) setDraftDeals(current => [...current, { deal, customization, extraCharge: 0 }]);
    else void addDealToOrder(deal, customization, 0);
  };

  const addDealToOrder = async (deal: Deal, customization: DealCustomization[], extraCharge: number) => {
    if (!selectedOrder) return;
    await supabase.from('order_items').insert({
      order_id: selectedOrder.id, menu_item_id: null, deal_id: deal.id,
      name: buildDealName(deal, customization),
      quantity: 1, price: deal.base_price + extraCharge, deal_customization: customization, notes: '', kds_status: 'new',
    });
    void loadItems(selectedOrder.id);
  };

  const addExtra = (item: MenuItem, variation: ItemVariation | null) => {
    const key = `${item.id}:${variation?.id ?? '-'}`;
    setCustomizeExtras(cur => cur.some(e => e.key === key)
      ? cur.map(e => e.key === key ? { ...e, quantity: e.quantity + 1 } : e)
      : [...cur, { key, item, variation, quantity: 1 }]);
  };

  const changeExtraQty = (key: string, qty: number) => {
    if (qty <= 0) setCustomizeExtras(cur => cur.filter(e => e.key !== key));
    else setCustomizeExtras(cur => cur.map(e => e.key === key ? { ...e, quantity: qty } : e));
  };

  const optionsExtra = Object.values(customizeSelections).reduce((s, c) => s + c.extra, 0);
  const extrasTotal = customizeExtras.reduce((s, e) => s + Number(e.variation ? e.variation.price : e.item.price) * e.quantity, 0);

  const confirmDealCustomization = async () => {
    if (!customizeDeal) return;
    const deal = customizeDeal;
    const optionLines: DealCustomization[] = getDealItems(deal.id).map(item => {
      const sel = customizeSelections[item.id] || { option: item.default_option, extra: 0 };
      return { deal_item_id: item.id, item_name: item.item_name, selected_option: sel.option, extra_price: sel.extra };
    });
    const customization = [...optionLines, ...extrasToCustomization(customizeExtras)];
    const extraCharge = customization.reduce((s, c) => s + c.extra_price, 0);

    if (dealTarget.mode === 'draft-new') {
      setDraftDeals(cur => [...cur, { deal, customization, extraCharge }]);
    } else if (dealTarget.mode === 'draft-edit') {
      const idx = dealTarget.index;
      setDraftDeals(cur => cur.map((d, i) => i === idx ? { deal, customization, extraCharge } : d));
    } else if (dealTarget.mode === 'order-new') {
      await addDealToOrder(deal, customization, extraCharge);
    } else if (selectedOrder) {
      await supabase.from('order_items').update({
        name: buildDealName(deal, customization), price: deal.base_price + extraCharge, deal_customization: customization,
      }).eq('id', dealTarget.itemId);
      void loadItems(selectedOrder.id);
    }
    setCustomizeDeal(null);
  };

  const removeDraftDeal = (idx: number) => setDraftDeals(c => c.filter((_, i) => i !== idx));

  const editDraftDeal = (idx: number) => {
    const d = draftDeals[idx];
    if (d) openDealModal(d.deal, { mode: 'draft-edit', index: idx }, d.customization);
  };

  const editOrderDeal = (itemId: string) => {
    const it = items.find(i => i.id === itemId);
    const deal = it?.deal_id ? deals.find(d => d.id === it.deal_id) : undefined;
    if (it && deal) openDealModal(deal, { mode: 'order-edit', itemId }, it.deal_customization || []);
  };

  // ---------- Confirm / existing order ----------
  const confirmOrder = async () => {
    if (draftItems.length === 0 && draftDeals.length === 0) return;
    if (orderType === 'dine_in' && !selectedTableId) return;
    const phone = orderType === 'dine_in' ? '' : normalizePhone(customerPhone);
    if (phone && phone.length < 10) { flash('Phone number poora likho (kam az kam 10 digits) ya khali chhor do.', true); return; }
    setSaving(true);

    if (phone) {
      await upsertCustomer({ name: customerName, phone, address: orderType === 'delivery' ? deliveryAddress : '' });
    }

    const created = await createOrder({
      order_type: orderType,
      table_id: orderType === 'dine_in' ? selectedTableId : null,
      staff_id: staff?.id || null,
      customer_name: orderType === 'dine_in' ? null : customerName.trim() || null,
      customer_phone: phone || null,
      delivery_address: orderType === 'delivery' ? deliveryAddress : null,
    });
    if (created) {
      for (const d of draftItems) {
        const price = d.variation ? Number(d.variation.price) : Number(d.item.price);
        const name = d.variation ? `${d.item.name} (${d.variation.name})` : d.item.name;
        await addOrderItem(created.id, {
          menu_item_id: d.item.id, name, price, quantity: d.quantity,
          variation_name: d.variation?.name || null,
        });
      }
      for (const dd of draftDeals) {
        await supabase.from('order_items').insert({
          order_id: created.id, menu_item_id: null, deal_id: dd.deal.id,
          name: buildDealName(dd.deal, dd.customization),
          quantity: 1, price: dd.deal.base_price + dd.extraCharge, deal_customization: dd.customization, notes: '', kds_status: 'new',
        });
      }
      if (orderType === 'dine_in' && selectedTableId) {
        await supabase.from('restaurant_tables').update({ status: 'occupied', updated_at: new Date().toISOString() }).eq('id', selectedTableId);
      }
      setDraftMode(false); setDraftItems([]); setDraftDeals([]);
      setActiveOrders(current => [created, ...current]);
      setSelectedOrderId(created.id);
      void load();
    } else { flash('Order create nahi hui. Dobara try karo.', true); }
    setSaving(false);
  };

  const addItemToOrder = async (menuItem: MenuItem, variation: ItemVariation | null) => {
    if (!selectedOrder) return;
    setSaving(true);
    const price = variation ? Number(variation.price) : Number(menuItem.price);
    const name = variation ? `${menuItem.name} (${variation.name})` : menuItem.name;
    const existing = items.find(item => item.menu_item_id === menuItem.id && item.variation_name === (variation?.name || null));
    if (existing) {
      const updated = await updateOrderItem(existing.id, { quantity: existing.quantity + 1 });
      if (updated) setItems(c => c.map(item => item.id === existing.id ? { ...item, quantity: item.quantity + 1 } : item));
    } else {
      const created = await addOrderItem(selectedOrder.id, {
        menu_item_id: menuItem.id, name, price, quantity: 1,
        variation_name: variation?.name || null,
      });
      if (created) setItems(c => [...c, created]);
    }
    setSaving(false);
  };

  const changeQuantity = async (item: OrderItem, quantity: number) => {
    setSaving(true);
    if (quantity <= 0) {
      if (await removeOrderItem(item.id)) setItems(c => c.filter(i => i.id !== item.id));
    } else if (await updateOrderItem(item.id, { quantity })) {
      setItems(c => c.map(i => i.id === item.id ? { ...i, quantity } : i));
    }
    setSaving(false);
  };

  const totalsPayload = () => ({
    subtotal: totals.subtotal, tax_amount: totals.tax, service_charge_amount: totals.serviceCharge,
    discount_amount: totals.discount, total: totals.total, discount_type: null, discount_value: 0,
  });

  const saveOrder = async () => {
    if (!selectedOrder) return;
    setSaving(true);
    await updateOrderTotals(selectedOrder.id, totalsPayload());
    setSaving(false); flash('Order saved.');
  };

  const sendToKitchen = async () => {
    if (!selectedOrder || items.length === 0) return;
    setSaving(true);
    await updateOrderTotals(selectedOrder.id, totalsPayload());
    const sent = await sendOrderToKitchen(selectedOrder.id);
    setSaving(false);
    if (sent) { setActiveOrders(c => c.map(o => o.id === selectedOrder.id ? { ...o, status: 'sent', total: totals.total } : o)); flash('Kitchen ko bhej diya!'); }
    else flash('Error. Dobara try karo.', true);
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  const menuDealsPanel = (onItemClick: (item: MenuItem) => void, onDealClick: (deal: Deal) => void, forDraft: boolean) => (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-3 flex gap-2">
        <button onClick={() => setMenuTab('menu')} className={`rounded-lg px-3 py-1.5 text-sm font-medium flex items-center gap-1.5 ${menuTab === 'menu' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}><Utensils size={13} /> Menu</button>
        <button onClick={() => setMenuTab('deals')} className={`rounded-lg px-3 py-1.5 text-sm font-medium flex items-center gap-1.5 ${menuTab === 'deals' ? 'bg-amber-500 text-white' : 'text-slate-500 hover:bg-slate-100'}`}><Tag size={13} /> Deals ({deals.length})</button>
      </div>
      {menuTab === 'menu' ? (
        <>
          <div className="border-b border-slate-100 px-5 py-3 flex items-center gap-3 overflow-x-auto">
            <button onClick={() => setCategoryId('all')} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${categoryId === 'all' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>All items</button>
            {menu.categories.filter(c => c.active).map(category => (
              <button key={category.id} onClick={() => setCategoryId(category.id)} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${categoryId === category.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>{category.name}</button>
            ))}
          </div>
          {visibleItems.length === 0 ? <EmptyState icon={Utensils} title="No items" message="Menu mein items add karo." /> : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 p-5">
              {visibleItems.map(item => {
                const variations = getVariations(item.id);
                const isExpanded = expandedItemId === item.id;
                return (
                  <div key={item.id} className={`rounded-xl border-2 bg-white overflow-hidden transition-all duration-200 ${isExpanded ? 'border-amber-400 shadow-lg shadow-amber-100' : 'border-slate-200 hover:border-amber-300 hover:shadow-md'}`}>
                    <button
                      disabled={saving}
                      onClick={() => {
                        if (variations.length === 0) onItemClick(item);
                        else setExpandedItemId(isExpanded ? null : item.id);
                      }}
                      className="w-full text-left"
                    >
                      <div className="w-full h-24 bg-slate-100 flex items-center justify-center overflow-hidden relative">
                        {item.image_url ? <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" /> : <ImageIcon size={24} className="text-slate-300" />}
                        {variations.length > 0 && (
                          <div className={`absolute bottom-1 right-1 rounded-full w-5 h-5 flex items-center justify-center text-white text-xs font-bold transition-all duration-200 ${isExpanded ? 'bg-amber-500 rotate-180' : 'bg-slate-400'}`}>▾</div>
                        )}
                      </div>
                      <div className="px-3 pt-2 pb-2">
                        <span className="block font-semibold text-slate-800 text-sm">{item.name}</span>
                        {variations.length === 0 && <span className="mt-0.5 block text-sm font-bold text-amber-600">{formatMoney(Number(item.price), settings)}</span>}
                        {variations.length > 0 && !isExpanded && <span className="mt-0.5 block text-xs text-slate-400">{variations.length} sizes available</span>}
                      </div>
                    </button>
                    <div className={`overflow-hidden transition-all duration-300 ease-in-out ${isExpanded ? 'max-h-96 opacity-100 translate-y-0' : 'max-h-0 opacity-0 -translate-y-2'}`}>
                      <div className="px-3 pb-3 flex flex-wrap gap-1.5 border-t border-amber-100 pt-2">
                        {variations.map(v => (
                          <button
                            key={v.id}
                            disabled={saving}
                            onClick={() => {
                              if (forDraft) addDraftItem(item, v);
                              else void addItemToOrder(item, v);
                              setExpandedItemId(null);
                            }}
                            className="flex-1 min-w-[70px] rounded-xl bg-amber-50 border-2 border-amber-200 hover:bg-amber-500 hover:border-amber-500 hover:text-white hover:scale-105 hover:shadow-md hover:shadow-amber-200 transition-all duration-150 px-2 py-2 text-center active:scale-95"
                          >
                            <span className="block text-xs font-bold text-slate-700">{v.name}</span>
                            <span className="block text-sm font-black text-amber-600">{formatMoney(Number(v.price), settings)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-5">
          {deals.length === 0 ? <EmptyState icon={Tag} title="Koi deal nahi" message="Deals section mein deals add karo." /> :
            deals.map(deal => {
              const dItems = getDealItems(deal.id);
              const hasChangeable = dItems.some(i => i.is_changeable);
              return (
                <button key={deal.id} onClick={() => onDealClick(deal)} className="rounded-xl border-2 border-amber-200 bg-amber-50 hover:border-amber-400 hover:shadow-md transition-all text-left p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-2xl font-black text-amber-500">#{deal.deal_number}</span>
                    <span className="text-lg font-bold text-slate-800">{formatMoney(deal.base_price, settings)}</span>
                  </div>
                  {deal.name && <p className="text-sm font-semibold text-slate-700 mb-1">{deal.name}</p>}
                  <div className="space-y-0.5">
                    {dItems.map(item => (
                      <p key={item.id} className="text-xs text-slate-600">• {item.item_name}{item.default_option ? ` (${item.default_option})` : ''}{item.is_changeable ? ' ✏️' : ''}</p>
                    ))}
                  </div>
                  <p className="text-xs mt-2 font-medium">{hasChangeable ? <span className="text-blue-600">Customize karein →</span> : <span className="text-amber-600">Tap to add →</span>}</p>
                </button>
              );
            })}
        </div>
      )}
    </Card>
  );

  const orderSummaryPanel = (
    isTotals: { subtotal: number; tax: number; service: number; total: number },
    cartItems: CartLine[],
    onRemoveItem: (id: string) => void,
    onChangeQty?: (id: string, qty: number) => void,
    onSave?: () => void,
    onSendKitchen?: () => void,
    orderLabel?: string,
    onEditItem?: (id: string) => void,
  ) => (
    <Card className="sticky top-6 overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div><h3 className="font-semibold text-slate-800">Current Order</h3>{orderLabel && <p className="text-xs text-slate-500 mt-0.5">{orderLabel}</p>}</div>
        <ShoppingBag size={20} className="text-amber-500" />
      </div>
      <div className="min-h-[160px] p-5">
        {cartItems.length === 0 ? <EmptyState icon={ShoppingBag} title="Khali hai" message="Items ya deals select karo." /> : (
          <div className="space-y-3">
            {cartItems.map(item => (
              <div key={item.id} className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800 leading-tight">{item.name}</p>
                  <p className="text-xs text-slate-500">{formatMoney(item.price, settings)} each</p>
                  {item.isDeal && onEditItem && (
                    <button onClick={() => onEditItem(item.id)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"><Pencil size={11} /> Customize / Extras</button>
                  )}
                </div>
                {onChangeQty && !item.isDeal ? (
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 flex-shrink-0">
                    <button onClick={() => onChangeQty(item.id, item.qty - 1)} className="rounded p-1 text-slate-500 hover:bg-white"><Minus size={12} /></button>
                    <span className="w-4 text-center text-xs font-semibold">{item.qty}</span>
                    <button onClick={() => onChangeQty(item.id, item.qty + 1)} className="rounded p-1 text-slate-500 hover:bg-white"><Plus size={12} /></button>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-slate-700 flex-shrink-0">x{item.qty}</span>
                )}
                <span className="text-sm font-semibold text-slate-800 w-16 text-right flex-shrink-0">{formatMoney(item.price * item.qty, settings)}</span>
                <button onClick={() => onRemoveItem(item.id)} className="text-slate-300 hover:text-red-500 flex-shrink-0"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-slate-100 px-5 py-4 space-y-1.5 text-sm">
        <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{formatMoney(isTotals.subtotal, settings)}</span></div>
        <div className="flex justify-between text-slate-500"><span>Tax</span><span>{formatMoney(isTotals.tax, settings)}</span></div>
        <div className="flex justify-between text-slate-500"><span>Service</span><span>{formatMoney(isTotals.service, settings)}</span></div>
        <div className="flex justify-between font-bold text-slate-800 border-t border-slate-100 pt-2 text-base"><span>Total</span><span>{formatMoney(isTotals.total, settings)}</span></div>
      </div>
      {message && <p className={`px-5 pb-2 text-sm ${messageError ? 'text-red-500' : 'text-emerald-600'}`}>{message}</p>}
      {onSave && onSendKitchen ? (
        <div className="grid grid-cols-2 gap-3 px-5 pb-5">
          <Button variant="outline" onClick={onSave} disabled={cartItems.length === 0} loading={saving}>Save</Button>
          <Button onClick={onSendKitchen} disabled={cartItems.length === 0} loading={saving}><Send size={14} /> Kitchen</Button>
        </div>
      ) : (
        <div className="px-5 pb-5">
          <Button className="w-full" onClick={() => void confirmOrder()} loading={saving} disabled={cartItems.length === 0}><Send size={14} /> Confirm Order</Button>
        </div>
      )}
    </Card>
  );

  const extraResults = menu.items.filter(i => i.available && (!dealSearch.trim() || i.name.toLowerCase().includes(dealSearch.trim().toLowerCase())));

  return (
    <div className="p-6 lg:p-8">
      <PageHeader title="Orders" subtitle="Menu ya deals se order lo"
        action={!draftMode ? <Button onClick={startNewOrder}><Plus size={16} /> New Order</Button> : undefined}
      />

      {draftMode ? (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
          <section>{menuDealsPanel(item => handleMenuItemClick(item, true), deal => handleDealClick(deal, true), true)}</section>
          <div>
            <Card className="p-4 mb-4">
              <div className="grid grid-cols-3 gap-2 mb-3">
                {(['dine_in', 'takeaway', 'delivery'] as OrderType[]).map(type => {
                  const Icon = TYPE_ICON[type];
                  return (
                    <button key={type} onClick={() => changeOrderType(type)} className={`rounded-xl border-2 py-2 flex flex-col items-center gap-1 ${orderType === type ? 'border-amber-500 bg-amber-50' : 'border-slate-200'}`}>
                      <Icon size={16} className={orderType === type ? 'text-amber-600' : 'text-slate-400'} />
                      <span className="text-xs font-medium">{TYPE_LABEL[type]}</span>
                    </button>
                  );
                })}
              </div>
              {orderType === 'dine_in' && freeTables.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {freeTables.map(t => (
                    <button key={t.id} onClick={() => setSelectedTableId(t.id)} className={`rounded-lg border-2 py-1.5 text-xs font-medium ${selectedTableId === t.id ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-600'}`}>{t.name || `T${t.table_number}`}</button>
                  ))}
                </div>
              )}
              {(orderType === 'takeaway' || orderType === 'delivery') && (
                <div className="space-y-2 mt-2">
                  {knownCustomer && (
                    <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs text-emerald-700">
                      <UserCheck size={13} /> Purana customer{knownCustomer.name ? ` — ${knownCustomer.name}` : ''} · {knownCustomer.visits || 0} visits
                    </div>
                  )}
                  <div className="relative">
                    <input
                      value={customerPhone}
                      onChange={e => {
                        const v = e.target.value;
                        setCustomerPhone(v);
                        if (knownCustomer && normalizePhone(v) !== normalizePhone(knownCustomer.phone)) setKnownCustomer(null);
                      }}
                      onFocus={() => setSuggestField('phone')}
                      onBlur={() => { setSuggestField(null); void lookupByPhone(); }}
                      placeholder="Phone number (optional)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                    {suggestField === 'phone' && suggestions.length > 0 && renderSuggestions()}
                  </div>
                  <div className="relative">
                    <input
                      value={customerName}
                      onChange={e => setCustomerName(e.target.value)}
                      onFocus={() => setSuggestField('name')}
                      onBlur={() => setSuggestField(null)}
                      placeholder="Customer naam (optional)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                    {suggestField === 'name' && suggestions.length > 0 && renderSuggestions()}
                  </div>
                  {orderType === 'delivery' && (
                    <>
                      <input value={deliveryAddress} onChange={e => setDeliveryAddress(e.target.value)} placeholder="Delivery address" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                      {addresses.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {addresses.map(a => (
                            <button key={a} onClick={() => setDeliveryAddress(a)} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${deliveryAddress === a ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-600 hover:border-amber-300'}`}>
                              <MapPin size={11} /> {a.length > 28 ? `${a.slice(0, 28)}…` : a}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              <button onClick={cancelDraft} className="mt-3 text-xs text-slate-400 hover:text-red-500">Cancel order</button>
            </Card>
            {orderSummaryPanel(
              draftTotals,
              [
                ...draftItems.map(d => ({
                  id: draftKey(d),
                  name: d.variation ? `${d.item.name} (${d.variation.name})` : d.item.name,
                  price: d.variation ? Number(d.variation.price) : Number(d.item.price),
                  qty: d.quantity,
                })),
                ...draftDeals.map((d, i) => ({ id: `deal-${i}`, name: buildDealName(d.deal, d.customization), price: d.deal.base_price + d.extraCharge, qty: 1, isDeal: true })),
              ],
              (id) => {
                if (id.startsWith('deal-')) removeDraftDeal(parseInt(id.replace('deal-', ''), 10));
                else changeDraftQty(id, 0);
              },
              (id, qty) => { if (!id.startsWith('deal-')) changeDraftQty(id, qty); },
              undefined, undefined, undefined,
              (id) => editDraftDeal(parseInt(id.replace('deal-', ''), 10)),
            )}
          </div>
        </div>
      ) : (
        <>
          {activeOrders.length === 0 ? (
            <Card><EmptyState icon={ShoppingBag} title="Koi active order nahi" message="New Order se shuru karo." /></Card>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
              <section>
                <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
                  {activeOrders.map(order => {
                    const Icon = TYPE_ICON[order.order_type];
                    const table = tableForOrder(order);
                    const label = order.order_type === 'dine_in' ? (table?.name || `Table ${table?.table_number ?? ''}`) : `${TYPE_LABEL[order.order_type]} #${order.order_number}`;
                    return (
                      <button key={order.id} onClick={() => { setSelectedOrderId(order.id); setCategoryId('all'); setMenuTab('menu'); }} className={`min-w-[140px] rounded-xl border-2 px-4 py-3 text-left flex items-start gap-2 ${selectedOrderId === order.id ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                        <Icon size={16} className="mt-0.5 text-slate-400 flex-shrink-0" />
                        <div>
                          <span className="block text-sm font-semibold text-slate-800">{label}</span>
                          <span className={`block text-xs capitalize ${order.status === 'sent' ? 'text-amber-600' : 'text-slate-500'}`}>{order.status === 'open' ? 'Not sent' : order.status}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {selectedOrder && menuDealsPanel(item => handleMenuItemClick(item, false), deal => handleDealClick(deal, false), false)}
              </section>
              {orderSummaryPanel(
                { subtotal: totals.subtotal, tax: totals.tax, service: totals.serviceCharge, total: totals.total },
                items.map(i => ({ id: i.id, name: i.name, price: Number(i.price), qty: i.quantity, isDeal: !!i.deal_id && deals.some(d => d.id === i.deal_id) })),
                (id) => { const item = items.find(i => i.id === id); if (item) void changeQuantity(item, 0); },
                (id, qty) => { const item = items.find(i => i.id === id); if (item) void changeQuantity(item, qty); },
                () => void saveOrder(),
                () => void sendToKitchen(),
                selectedOrder ? (selectedOrder.order_type === 'dine_in' ? (tableForOrder(selectedOrder)?.name || `Table ${tableForOrder(selectedOrder)?.table_number}`) : `${TYPE_LABEL[selectedOrder.order_type]}${selectedOrder.customer_name ? ` — ${selectedOrder.customer_name}` : ''}`) : '',
                editOrderDeal,
              )}
            </div>
          )}
        </>
      )}

      {/* Deal customize modal: options + search + extras */}
      <Modal open={!!customizeDeal} onClose={() => setCustomizeDeal(null)} size="lg" title={customizeDeal ? `Deal #${customizeDeal.deal_number}${customizeDeal.name ? ` - ${customizeDeal.name}` : ''}` : ''}>
        {customizeDeal && (
          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
            <p className="text-sm text-slate-500">Base price: <strong>{formatMoney(customizeDeal.base_price, settings)}</strong></p>

            {getDealItems(customizeDeal.id).map(item => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                <p className="font-semibold text-slate-800 mb-2">{item.item_name}</p>
                {item.is_changeable && item.options && (item.options as unknown[]).length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setCustomizeSelections(s => ({ ...s, [item.id]: { option: item.default_option, extra: 0 } }))} className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-all ${customizeSelections[item.id]?.option === item.default_option ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-600'}`}>
                      {item.default_option} <span className="text-xs text-slate-400">(default)</span>
                    </button>
                    {(item.options as { label: string; extra_price: number }[]).filter(o => o.label !== item.default_option).map((opt, i) => (
                      <button key={i} onClick={() => setCustomizeSelections(s => ({ ...s, [item.id]: { option: opt.label, extra: opt.extra_price } }))} className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-all ${customizeSelections[item.id]?.option === opt.label ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-600'}`}>
                        {opt.label}
                        {opt.extra_price > 0 && <span className="ml-1 text-xs text-emerald-600">+Rs {opt.extra_price}</span>}
                        {opt.extra_price < 0 && <span className="ml-1 text-xs text-red-500">-Rs {Math.abs(opt.extra_price)}</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 bg-slate-50 px-3 py-2 rounded-lg">{item.default_option || 'Fixed'}</p>
                )}
              </div>
            ))}

            {/* Extra items from menu */}
            <div className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/40 p-4">
              <p className="font-semibold text-slate-800 mb-2">Extra items (menu se add karo)</p>
              <div className="relative mb-3">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={dealSearch}
                  onChange={e => setDealSearch(e.target.value)}
                  placeholder="Search karo — jaise pizza, burger, pepsi..."
                  className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                {extraResults.length === 0 ? (
                  <p className="p-3 text-sm text-slate-400">Koi item nahi mila.</p>
                ) : extraResults.map(mi => {
                  const vars = getVariations(mi.id);
                  return (
                    <div key={mi.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="text-sm font-medium text-slate-700">{mi.name}</span>
                      {vars.length === 0 ? (
                        <button onClick={() => addExtra(mi, null)} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 hover:bg-amber-500 hover:text-white transition-all active:scale-95">
                          <Plus size={12} /> {formatMoney(Number(mi.price), settings)}
                        </button>
                      ) : (
                        <div className="flex flex-wrap justify-end gap-1">
                          {vars.map(v => (
                            <button key={v.id} onClick={() => addExtra(mi, v)} className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-500 hover:text-white transition-all active:scale-95">
                              {v.name} · {formatMoney(Number(v.price), settings)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {customizeExtras.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-medium text-slate-500">Add kiye gaye extras:</p>
                  {customizeExtras.map(e => (
                    <div key={e.key} className="flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2">
                      <span className="flex-1 text-sm font-medium text-slate-800">{e.variation ? `${e.item.name} (${e.variation.name})` : e.item.name}</span>
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        <button onClick={() => changeExtraQty(e.key, e.quantity - 1)} className="rounded p-1 text-slate-500 hover:bg-white"><Minus size={12} /></button>
                        <span className="w-5 text-center text-xs font-semibold">{e.quantity}</span>
                        <button onClick={() => changeExtraQty(e.key, e.quantity + 1)} className="rounded p-1 text-slate-500 hover:bg-white"><Plus size={12} /></button>
                      </div>
                      <span className="w-20 text-right text-sm font-semibold text-slate-800">{formatMoney(Number(e.variation ? e.variation.price : e.item.price) * e.quantity, settings)}</span>
                      <button onClick={() => changeExtraQty(e.key, 0)} className="text-slate-300 hover:text-red-500"><X size={14} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(optionsExtra !== 0 || extrasTotal > 0) && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-sm space-y-1">
                {optionsExtra !== 0 && <div className="flex justify-between text-amber-700"><span>Size/option ka farq:</span><span className="font-semibold">{optionsExtra > 0 ? '+' : '-'}Rs {Math.abs(optionsExtra)}</span></div>}
                {extrasTotal > 0 && <div className="flex justify-between text-amber-700"><span>Extra items:</span><span className="font-semibold">+Rs {extrasTotal}</span></div>}
              </div>
            )}

            <div className="flex gap-3 justify-end pt-2 border-t border-slate-100">
              <Button variant="outline" onClick={() => setCustomizeDeal(null)}>Cancel</Button>
              <Button onClick={() => void confirmDealCustomization()}>
                <Plus size={14} /> {dealTarget.mode.endsWith('edit') ? 'Update' : 'Add'} — {formatMoney(customizeDeal.base_price + optionsExtra + extrasTotal, settings)}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
