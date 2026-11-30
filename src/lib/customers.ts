import { supabase } from './supabase';
import type { Order, OrderItem } from './types';

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  loyalty_points: number;
  total_spent: number;
  visits: number;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderRow {
  order: Order;
  items: OrderItem[];
}

/** Phone ko sirf digits mein badal do, aur Pakistani format (03xxxxxxxxx) mein le aao. */
export function normalizePhone(raw: string | null | undefined): string {
  let d = (raw || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = '0' + d.slice(4);
  else if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
  else if (d.length === 10 && d.startsWith('3')) d = '0' + d;
  return d;
}

/** Purane data ke liye: same number ke mumkin formats. */
export function phoneVariants(raw: string | null | undefined): string[] {
  const n = normalizePhone(raw);
  const set = new Set<string>();
  if (n) set.add(n);
  if (raw && raw.trim()) set.add(raw.trim());
  if (n.length === 11 && n.startsWith('0')) {
    set.add('92' + n.slice(1));
    set.add('+92' + n.slice(1));
    set.add(n.slice(1));
  }
  return Array.from(set);
}

export function isValidPhone(raw: string | null | undefined): boolean {
  return normalizePhone(raw).length >= 10;
}

/** Naam ya phone ke kuch digits likhte hi suggestions. */
export async function searchCustomers(query: string): Promise<CustomerRecord[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, '');
  const looksLikePhone = /^[\d\s+\-()]+$/.test(q);
  let req = supabase.from('customers').select('*');
  if (looksLikePhone) {
    if (digits.length < 3) return [];
    req = req.ilike('phone', `%${digits}%`);
  } else {
    req = req.ilike('name', `%${q.replace(/[%,]/g, '')}%`);
  }
  const { data } = await req.order('updated_at', { ascending: false }).limit(6);
  return ((data || []) as CustomerRecord[]).filter(c => c.phone);
}

export async function findCustomerByPhone(phone: string): Promise<CustomerRecord | null> {
  const variants = phoneVariants(phone);
  if (variants.length === 0) return null;
  const { data } = await supabase.from('customers').select('*').in('phone', variants).limit(1);
  return ((data || [])[0] as CustomerRecord | undefined) || null;
}

/** Customer ko save karo ya update karo. Phone valid na ho to kuch nahi karta. */
export async function upsertCustomer(params: { name?: string | null; phone: string; address?: string | null }): Promise<CustomerRecord | null> {
  const phone = normalizePhone(params.phone);
  if (phone.length < 10) return null;
  const name = (params.name || '').trim();
  const address = (params.address || '').trim();
  const existing = await findCustomerByPhone(phone);
  const now = new Date().toISOString();

  if (existing) {
    const patch: Record<string, unknown> = { updated_at: now };
    if (existing.phone !== phone) patch.phone = phone;
    if (name && !existing.name) patch.name = name;
    if (address && address !== existing.address) patch.address = address;
    if (Object.keys(patch).length > 1) {
      let { error } = await supabase.from('customers').update(patch).eq('id', existing.id);
      if (error && 'address' in patch) {
        delete patch.address;
        ({ error } = await supabase.from('customers').update(patch).eq('id', existing.id));
      }
    }
    return { ...existing, ...(patch as Partial<CustomerRecord>) };
  }

  const row = { name, phone, address, loyalty_points: 0, total_spent: 0, visits: 0 };
  let { data, error } = await supabase.from('customers').insert(row).select().single();
  if (error) {
    // address column abhi na bana ho to bina address ke save karo
    ({ data, error } = await supabase.from('customers').insert({ name, phone, loyalty_points: 0, total_spent: 0, visits: 0 }).select().single());
  }
  if (error) return null;
  return data as CustomerRecord;
}

/** Customer ke purane delivery addresses (naya pehle). */
export async function getCustomerAddresses(phone: string, savedAddress?: string | null): Promise<string[]> {
  const variants = phoneVariants(phone);
  if (variants.length === 0) return savedAddress ? [savedAddress] : [];
  const { data } = await supabase.from('orders').select('delivery_address, created_at')
    .in('customer_phone', variants).not('delivery_address', 'is', null)
    .order('created_at', { ascending: false }).limit(30);
  const list: string[] = [];
  ((data || []) as { delivery_address: string | null }[]).forEach(r => {
    const a = (r.delivery_address || '').trim();
    if (a && !list.includes(a)) list.push(a);
  });
  const saved = (savedAddress || '').trim();
  if (saved && !list.includes(saved)) list.push(saved);
  return list;
}

/** Customer ke saare orders (paid, unpaid, cancelled) items ke saath. */
export async function getCustomerOrders(phone: string): Promise<CustomerOrderRow[]> {
  const variants = phoneVariants(phone);
  if (variants.length === 0) return [];
  const { data: orderData } = await supabase.from('orders').select('*')
    .in('customer_phone', variants).order('created_at', { ascending: false }).limit(100);
  const orders = (orderData || []) as Order[];
  if (orders.length === 0) return [];
  const { data: itemData } = await supabase.from('order_items').select('*')
    .in('order_id', orders.map(o => o.id)).order('created_at', { ascending: true });
  const items = (itemData || []) as OrderItem[];
  return orders.map(order => ({ order, items: items.filter(i => i.order_id === order.id) }));
}
