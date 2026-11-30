import { supabase } from './supabase';
import type { KhataEntry, PaymentMethod } from './types';

export interface KhataBalance {
  customer_id: string;
  debit: number;
  credit: number;
  balance: number;
}

export async function getKhataEntries(customerId?: string): Promise<KhataEntry[]> {
  let q = supabase.from('khata_entries').select('*').order('created_at', { ascending: true });
  if (customerId) q = q.eq('customer_id', customerId);
  const { data, error } = await q;
  if (error) { console.error(error); return []; }
  return (data || []) as KhataEntry[];
}

export async function getAllBalances(): Promise<Record<string, KhataBalance>> {
  const { data, error } = await supabase.from('khata_entries').select('customer_id, type, amount');
  if (error || !data) return {};
  const map: Record<string, KhataBalance> = {};
  data.forEach((row: any) => {
    const id = row.customer_id;
    if (!map[id]) map[id] = { customer_id: id, debit: 0, credit: 0, balance: 0 };
    if (row.type === 'debit') map[id].debit += Number(row.amount);
    else map[id].credit += Number(row.amount);
  });
  Object.values(map).forEach(b => { b.balance = Math.round((b.debit - b.credit) * 100) / 100; });
  return map;
}

export async function getCustomerBalance(customerId: string): Promise<number> {
  const { data, error } = await supabase.from('khata_entries').select('type, amount').eq('customer_id', customerId);
  if (error || !data) return 0;
  const bal = data.reduce((s: number, r: any) => s + (r.type === 'debit' ? Number(r.amount) : -Number(r.amount)), 0);
  return Math.round(bal * 100) / 100;
}

export async function addKhataDebit(params: {
  customerId: string; orderId?: string | null; amount: number; notes?: string; staffId?: string | null;
}): Promise<KhataEntry | null> {
  const { data, error } = await supabase.from('khata_entries').insert({
    customer_id: params.customerId,
    order_id: params.orderId || null,
    type: 'debit',
    amount: params.amount,
    method: null,
    notes: params.notes || '',
    staff_id: params.staffId || null,
  }).select().single();
  if (error) { console.error(error); return null; }
  return data as KhataEntry;
}

export async function addKhataCredit(params: {
  customerId: string; amount: number; method: PaymentMethod; notes?: string; staffId?: string | null;
}): Promise<KhataEntry | null> {
  const { data, error } = await supabase.from('khata_entries').insert({
    customer_id: params.customerId,
    order_id: null,
    type: 'credit',
    amount: params.amount,
    method: params.method,
    notes: params.notes || '',
    staff_id: params.staffId || null,
  }).select().single();
  if (error) { console.error(error); return null; }
  return data as KhataEntry;
}

export function khataWhatsAppMessage(
  customer: { name: string; phone: string },
  balance: number,
  settings: { restaurant_name: string; currency_symbol: string; phone: string }
): string {
  const lines = [
    `Assalam o Alaikum ${customer.name || ''},`,
    '',
    `Aap ka restaurant khata:`,
    `${settings.restaurant_name}`,
    `Baqaya: ${settings.currency_symbol} ${balance.toFixed(0)}`,
    '',
    `Baraye meharbani apna baqaya clear karne ki koshish karein.`,
    settings.phone ? `Rabta: ${settings.phone}` : '',
    '',
    `Shukriya!`,
  ].filter(Boolean);
  return lines.join('\n');
}

export function phoneToWhatsApp(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '92' + digits.slice(1);
  if (!digits.startsWith('92') && digits.length === 10) digits = '92' + digits;
  return digits;
}