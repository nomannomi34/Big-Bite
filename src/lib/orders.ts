import { supabase } from './supabase';
import { getSettings } from './settings';
import type { Order, OrderItem, Settings, Payment, PaymentMethod, OrderType, TableStatus, MenuItem, Category, ItemVariation } from './types';

export async function generateOrderNumber(): Promise<number> {
  const { data } = await supabase.from('orders').select('order_number').order('order_number', { ascending: false }).limit(1).maybeSingle();
  if (!data) return 1;
  return (data.order_number || 0) + 1;
}

export async function createOrder(params: {
  order_type: OrderType;
  table_id?: string | null;
  staff_id?: string | null;
  customer_phone?: string | null;
  customer_name?: string | null;
  delivery_address?: string | null;
  notes?: string;
}): Promise<Order | null> {
  const orderNumber = await generateOrderNumber();
  const { data, error } = await supabase.from('orders').insert({
    order_number: orderNumber,
    order_type: params.order_type,
    table_id: params.table_id || null,
    staff_id: params.staff_id || null,
    status: 'open',
    customer_phone: params.customer_phone || null,
    customer_name: params.customer_name || null,
    delivery_address: params.delivery_address || null,
    notes: params.notes || '',
  }).select().single();
  if (error) return null;
  return data as Order;
}

export async function getTableOrder(tableId: string): Promise<Order | null> {
  const { data } = await supabase.from('orders').select('*').eq('table_id', tableId).in('status', ['open', 'sent', 'preparing', 'ready']).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data as Order | null;
}

export async function getOrderItems(orderId: string): Promise<OrderItem[]> {
  const { data } = await supabase.from('order_items').select('*').eq('order_id', orderId).order('created_at', { ascending: true });
  return (data || []) as OrderItem[];
}

export async function addOrderItem(orderId: string, item: { menu_item_id: string; name: string; price: number; quantity: number; variation_name?: string | null; notes?: string }): Promise<OrderItem | null> {
  const { data, error } = await supabase.from('order_items').insert({
    order_id: orderId,
    menu_item_id: item.menu_item_id,
    name: item.name,
    price: item.price,
    quantity: item.quantity,
    variation_name: item.variation_name || null,
    notes: item.notes || '',
    kds_status: 'new',
  }).select().single();
  if (error) return null;
  return data as OrderItem;
}

export async function updateOrderItem(itemId: string, updates: Partial<OrderItem>): Promise<boolean> {
  const { error } = await supabase.from('order_items').update(updates).eq('id', itemId);
  return !error;
}

export async function removeOrderItem(itemId: string): Promise<boolean> {
  const { error } = await supabase.from('order_items').delete().eq('id', itemId);
  return !error;
}

export async function sendOrderToKitchen(orderId: string): Promise<boolean> {
  const { error } = await supabase.from('orders').update({
    status: 'sent',
    kot_printed: true,
    updated_at: new Date().toISOString(),
  }).eq('id', orderId);

  if (error) return false;

  const { data: items } = await supabase
    .from('order_items')
    .select('menu_item_id, quantity')
    .eq('order_id', orderId);

  if (items) {
    for (const item of items) {
      if (!item.menu_item_id) continue;
      const { data: recipes } = await supabase
        .from('recipes')
        .select('inventory_item_id, quantity')
        .eq('menu_item_id', item.menu_item_id);
      if (recipes) {
        for (const recipe of recipes) {
          const deductQty = Number(recipe.quantity) * item.quantity;
          const { data: inv } = await supabase
            .from('inventory_items')
            .select('id, quantity')
            .eq('id', recipe.inventory_item_id)
            .maybeSingle();
          if (inv) {
            const newQty = Math.max(0, Number(inv.quantity) - deductQty);
            await supabase.from('inventory_items')
              .update({ quantity: newQty, updated_at: new Date().toISOString() })
              .eq('id', inv.id);
            await supabase.from('inventory_transactions').insert({
              inventory_item_id: recipe.inventory_item_id,
              type: 'out',
              quantity: deductQty,
              reason: `Order #${orderId}`,
            });
          }
        }
      }
    }
  }
  return true;
}

export function calculateTotals(
  items: { price: number; quantity: number }[],
  taxPercent: number,
  serviceChargePercent: number,
  discountType: 'fixed' | 'percentage' | null,
  discountValue: number
): { subtotal: number; discount: number; tax: number; serviceCharge: number; total: number } {
  const subtotal = items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  let discount = 0;
  if (discountType === 'fixed') discount = Math.min(discountValue, subtotal);
  else if (discountType === 'percentage') discount = (subtotal * discountValue) / 100;
  const afterDiscount = subtotal - discount;
  const tax = (afterDiscount * (taxPercent || 0)) / 100;
  const serviceCharge = (afterDiscount * (serviceChargePercent || 0)) / 100;
  const total = afterDiscount + tax + serviceCharge;
  return {
    subtotal: Math.round(subtotal * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    serviceCharge: Math.round(serviceCharge * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

export async function updateOrderTotals(orderId: string, totals: { subtotal: number; tax_amount: number; service_charge_amount: number; discount_amount: number; total: number; discount_type: string | null; discount_value: number }): Promise<boolean> {
  const { error } = await supabase.from('orders').update({
    subtotal: totals.subtotal, tax_amount: totals.tax_amount, service_charge_amount: totals.service_charge_amount,
    discount_amount: totals.discount_amount, total: totals.total, discount_type: totals.discount_type, discount_value: totals.discount_value,
    updated_at: new Date().toISOString(),
  }).eq('id', orderId);
  return !error;
}

export async function processPayment(orderId: string, method: PaymentMethod, amount: number, staffId: string | null, customerPhone?: string | null): Promise<Payment | null> {
  const { data, error } = await supabase.from('payments').insert({ order_id: orderId, method, amount, staff_id: staffId }).select().single();
  if (error) return null;
  await supabase.from('orders').update({ status: 'paid', updated_at: new Date().toISOString() }).eq('id', orderId);
  const { data: order } = await supabase.from('orders').select('table_id, customer_phone').eq('id', orderId).maybeSingle();
  if (order?.table_id) await setTableStatus(order.table_id, 'free');
  const phone = customerPhone || order?.customer_phone;
  if (phone) {
    const settings = await getSettings();
    if (settings) await updateCustomerLoyalty(phone, amount);
  }
  return data as Payment;
}

export async function cancelOrder(orderId: string, reason: string, staffId: string | null): Promise<boolean> {
  // 1. Pehle order ki details nikaalein taake pata chale table kaunsi hai
  const { data: order } = await supabase.from('orders').select('table_id').eq('id', orderId).maybeSingle();

  // 2. Order ka status 'cancelled' karein
  const { error } = await supabase.from('orders').update({ 
    status: 'cancelled', 
    updated_at: new Date().toISOString() 
  }).eq('id', orderId);
  
  if (error) return false;

  // 3. Table ko free karein (Agar Dine-in order tha)
  if (order?.table_id) {
    await setTableStatus(order.table_id, 'free');
  }

  // 4. Cancellation ki wajah save karein (Agar error aaye tab bhi koi masla nahi)
  await supabase.from('cancellations').insert({ 
    order_id: orderId, 
    reason, 
    staff_id: staffId 
  });
  
  return true;
}

export async function setTableStatus(tableId: string, status: TableStatus): Promise<boolean> {
  const { error } = await supabase.from('restaurant_tables').update({ status, updated_at: new Date().toISOString() }).eq('id', tableId);
  return !error;
}

export async function updateCustomerLoyalty(phone: string, amount: number): Promise<void> {
  if (!phone) return;
  const points = Math.floor(amount / 100);
  const { data: existing } = await supabase.from('customers').select('*').eq('phone', phone).maybeSingle();
  if (existing) {
    await supabase.from('customers').update({
      loyalty_points: (existing.loyalty_points || 0) + points,
      total_spent: (existing.total_spent || 0) + amount,
      visits: (existing.visits || 0) + 1,
      updated_at: new Date().toISOString(),
    }).eq('id', existing.id);
  } else {
    await supabase.from('customers').insert({ phone, name: '', loyalty_points: points, total_spent: amount, visits: 1 });
  }
}

export async function loadMenuData() {
  const [itemsRes, categoriesRes, variationsRes] = await Promise.all([
    supabase.from('menu_items').select('*').order('display_order'),
    supabase.from('categories').select('*').order('display_order'),
    supabase.from('item_variations').select('*').order('display_order'),
  ]);
  return {
    items: (itemsRes.data || []) as MenuItem[],
    categories: (categoriesRes.data || []) as Category[],
    variations: (variationsRes.data || []) as ItemVariation[],
  };
}

export async function getBillableOrders(): Promise<Order[]> {
  const { data } = await supabase.from('orders').select('*').in('status', ['sent', 'preparing', 'ready', 'billed']).order('created_at', { ascending: false });
  return (data || []) as Order[];
}

export function printReceipt(order: Order, items: OrderItem[], payments: Payment[], settings: Settings, tableNumber?: number) {
  const sym = settings.currency_symbol || 'Rs';
  const date = new Date(order.created_at);
  const dateStr = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const typeLabel = order.order_type === 'dine_in' ? `Dine-in${tableNumber ? ` - Table ${tableNumber}` : ''}` : order.order_type.charAt(0).toUpperCase() + order.order_type.slice(1);

  const itemsHtml = items.map(item => `
    <div class="line"><span>${item.quantity}x ${item.name}${item.variation_name ? ` (${item.variation_name})` : ''}</span><span>${sym} ${(item.price * item.quantity).toFixed(2)}</span></div>`).join('');
  const paymentsHtml = payments.map(p => `<div class="line"><span>${p.method.toUpperCase()}</span><span>${sym} ${Number(p.amount).toFixed(2)}</span></div>`).join('');

  const html = `<!DOCTYPE html><html><head><title>Receipt #${order.order_number}</title><style>
    body{margin:0;font-family:'Courier New',monospace;font-size:12px;color:#000}
    .receipt{width:280px;margin:0 auto;padding:8px}
    .center{text-align:center}.bold{font-weight:bold}
    .separator{border-top:1px dashed #000;margin:6px 0}
    .line{display:flex;justify-content:space-between;margin:2px 0}
    @media print{body{margin:0}}
  </style></head><body><div class="receipt">
    <div class="center bold" style="font-size:16px">${settings.restaurant_name}</div>
    ${settings.address ? `<div class="center">${settings.address}</div>` : ''}
    ${settings.phone ? `<div class="center">Phone: ${settings.phone}</div>` : ''}
    <div class="separator"></div>
    <div class="line"><span>Order #${order.order_number}</span><span>${typeLabel}</span></div>
    <div class="line"><span>${dateStr}</span><span>${timeStr}</span></div>
    <div class="separator"></div>${itemsHtml}<div class="separator"></div>
    <div class="line"><span>Subtotal</span><span>${sym} ${Number(order.subtotal).toFixed(2)}</span></div>
    ${order.discount_amount > 0 ? `<div class="line"><span>Discount</span><span>- ${sym} ${Number(order.discount_amount).toFixed(2)}</span></div>` : ''}
    ${order.tax_amount > 0 ? `<div class="line"><span>Tax</span><span>${sym} ${Number(order.tax_amount).toFixed(2)}</span></div>` : ''}
    ${order.service_charge_amount > 0 ? `<div class="line"><span>Service Charge</span><span>${sym} ${Number(order.service_charge_amount).toFixed(2)}</span></div>` : ''}
    <div class="separator"></div>
    <div class="line bold" style="font-size:14px"><span>TOTAL</span><span>${sym} ${Number(order.total).toFixed(2)}</span></div>
    <div class="separator"></div>${paymentsHtml}<div class="separator"></div>
    <div class="center" style="margin-top:8px">${settings.receipt_footer || 'Thank you!'}</div>
  </div><script>window.onload=function(){window.print();setTimeout(function(){window.close()},500)}</script></body></html>`;

  const w = window.open('', '_blank', 'width=400,height=600');
  if (!w) { alert('Please allow popups to print receipts'); return; }
  w.document.write(html); w.document.close();
}

export function printKOT(order: Order, items: OrderItem[], tableNumber?: number) {
  const date = new Date(order.created_at);
  const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const itemsHtml = items.map(item => `<div class="line bold"><span>${item.quantity}x ${item.name}${item.variation_name ? ` (${item.variation_name})` : ''}</span></div>${item.notes ? `<div class="notes">  ${item.notes}</div>` : ''}`).join('');
  const typeLabel = order.order_type === 'dine_in' ? `Table ${tableNumber || ''}` : order.order_type.toUpperCase();

  const html = `<!DOCTYPE html><html><head><title>KOT #${order.order_number}</title><style>
    body{margin:0;font-family:'Courier New',monospace;font-size:14px;color:#000}
    .kot{width:280px;margin:0 auto;padding:8px}
    .center{text-align:center}.bold{font-weight:bold}
    .separator{border-top:1px dashed #000;margin:6px 0}
    .line{margin:4px 0}.notes{font-style:italic;margin-left:20px}
    .header{font-size:18px;font-weight:bold;text-align:center;margin-bottom:8px}
    @media print{body{margin:0}}
  </style></head><body><div class="kot">
    <div class="header">KITCHEN ORDER TICKET</div><div class="separator"></div>
    <div class="line bold">Order #${order.order_number}</div>
    <div class="line">${typeLabel}</div><div class="line">Time: ${timeStr}</div>
    <div class="separator"></div>${itemsHtml}<div class="separator"></div>
    <div class="center bold">*** PREPARE ***</div>
  </div><script>window.onload=function(){window.print();setTimeout(function(){window.close()},500)}</script></body></html>`;

  const w = window.open('', '_blank', 'width=400,height=600');
  if (!w) { alert('Please allow popups to print KOT'); return; }
  w.document.write(html); w.document.close();
}
