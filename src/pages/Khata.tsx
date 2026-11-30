import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen, Search, Phone, MessageCircle, Printer, Wallet, ChevronRight, Users, ArrowDownCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import {
  addKhataCredit, getKhataEntries, getAllBalances, khataWhatsAppMessage, phoneToWhatsApp,
  type KhataBalance,
} from '@/lib/khata';
import type { Customer, KhataEntry, PaymentMethod, Settings } from '@/lib/types';

const PAY_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'EasyPaisa' },
  { value: 'card', label: 'Card' },
];

interface LedgerRow { date: string; description: string; debit: number; credit: number; running: number; }

export function Khata() {
  const { staff } = useAuth();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<Record<string, KhataBalance>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Customer | null>(null);
  const [entries, setEntries] = useState<KhataEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: custData }, restaurantSettings, bal] = await Promise.all([
      supabase.from('customers').select('*').order('updated_at', { ascending: false }),
      getSettings(),
      getAllBalances(),
    ]);
    setCustomers((custData || []) as Customer[]);
    setSettings(restaurantSettings);
    setBalances(bal);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openCustomer = async (customer: Customer) => {
    setSelected(customer);
    setEntries([]);
    setEntriesLoading(true);
    const rows = await getKhataEntries(customer.id);
    setEntries(rows);
    setEntriesLoading(false);
  };

  const ledgerRows = useMemo<LedgerRow[]>(() => {
    let running = 0;
    return entries.map(e => {
      const debit = e.type === 'debit' ? Number(e.amount) : 0;
      const credit = e.type === 'credit' ? Number(e.amount) : 0;
      running = Math.round((running + debit - credit) * 100) / 100;
      return {
        date: e.created_at,
        description: e.type === 'debit'
          ? `Udhaar${e.order_id ? ' (Order)' : ''}${e.notes ? ' — ' + e.notes : ''}`
          : `Payment${e.method ? ' ' + e.method.toUpperCase() : ''}${e.notes ? ' — ' + e.notes : ''}`,
        debit, credit, running,
      };
    });
  }, [entries]);

  const totalOutstanding = useMemo(
    () => Object.values(balances).reduce((s, b) => s + Math.max(0, b.balance), 0),
    [balances]
  );

  const withBalance = useMemo(
    () => customers.map(c => ({ customer: c, balance: balances[c.id]?.balance || 0 }))
      .filter(({ balance }) => balance > 0)
      .sort((a, b) => b.balance - a.balance),
    [customers, balances]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = search.replace(/\D/g, '');
    if (!q) return withBalance;
    return withBalance.filter(({ customer: c }) =>
      (c.name || '').toLowerCase().includes(q) || (digits.length >= 3 && (c.phone || '').includes(digits))
    );
  }, [withBalance, search]);

  const openPay = () => {
    if (!selected) return;
    setPayModalOpen(true);
    setPayAmount('');
    setPayMethod('cash');
    setPayNotes('');
    setPayError('');
  };

  const submitPayment = async () => {
    if (!selected) return;
    const amt = Number(payAmount);
    const bal = balances[selected.id]?.balance || 0;
    if (!amt || amt <= 0) { setPayError('Amount sahi likho.'); return; }
    if (amt > bal) { setPayError(`Baqaya ${formatMoney(bal, settings)} hai, is se zyada nahi le sakte.`); return; }
    setSaving(true);
    const entry = await addKhataCredit({
      customerId: selected.id, amount: amt, method: payMethod, notes: payNotes, staffId: staff?.id || null,
    });
    setSaving(false);
    if (!entry) { setPayError('Payment save nahi hui. Dobara try karo.'); return; }
    setPayModalOpen(false);
    await openCustomer(selected);
    await load();
  };

  const sendWhatsApp = () => {
    if (!selected || !settings) return;
    const bal = balances[selected.id]?.balance || 0;
    if (bal <= 0) return;
    const msg = khataWhatsAppMessage(selected, bal, settings);
    window.open(`https://wa.me/${phoneToWhatsApp(selected.phone)}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const printStatement = () => {
    if (!selected || !settings) return;
    const bal = balances[selected.id]?.balance || 0;
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) return;
    const rowsHtml = ledgerRows.map(r => `
      <tr>
        <td>${new Date(r.date).toLocaleDateString('en-GB')}</td>
        <td>${r.description}</td>
        <td style="text-align:right">${r.debit ? settings.currency_symbol + ' ' + r.debit : '—'}</td>
        <td style="text-align:right">${r.credit ? settings.currency_symbol + ' ' + r.credit : '—'}</td>
        <td style="text-align:right"><strong>${r.running}</strong></td>
      </tr>`).join('');
    w.document.write(`
      <html><head><title>Khata Statement — ${selected.name || selected.phone}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:20px;}
        h1{font-size:20px;margin:0 0 4px;}h2{font-size:14px;margin:16px 0 4px;color:#555;font-weight:normal;}
        table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px;}
        th{background:#f3f4f6;padding:8px;text-align:left;border-bottom:2px solid #e5e7eb;}
        td{padding:6px 8px;border-bottom:1px solid #e5e7eb;}
        .total{font-size:16px;margin-top:16px;padding:10px;background:#fff7ed;border-left:4px solid #f59e0b;}
      </style></head><body>
        <h1>${settings.restaurant_name} — Khata Statement</h1>
        <div>${settings.address || ''} ${settings.phone ? ' | ' + settings.phone : ''}</div>
        <h2>Customer: ${selected.name || '—'} (${selected.phone})</h2>
        <table>
          <thead><tr><th>Date</th><th>Description</th><th style="text-align:right">Udhaar</th><th style="text-align:right">Jama</th><th style="text-align:right">Baqaya</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="total"><strong>Total Baqaya: ${settings.currency_symbol} ${bal}</strong></div>
        <p style="margin-top:20px;font-size:11px;color:#888">Printed: ${new Date().toLocaleString('en-GB')}</p>
      </body></html>
    `);
    w.document.close();
    w.print();
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Khata (Udhaar)"
        subtitle="Customer baqaye, ledger, aur payment recovery — sab ek jagah"
        action={<Button variant="outline" onClick={() => void load()}>Refresh</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
        <Card className="p-5 bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-amber-200">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500 text-white flex items-center justify-center"><Wallet size={22} /></div>
            <div>
              <p className="text-xs text-amber-700">Kul Baqaya</p>
              <p className="text-2xl font-bold text-amber-800">{formatMoney(totalOutstanding, settings)}</p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center"><Users size={22} /></div>
            <div>
              <p className="text-xs text-slate-500">Customers with baqaya</p>
              <p className="text-2xl font-bold text-slate-800">{withBalance.length}</p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center"><BookOpen size={22} /></div>
            <div>
              <p className="text-xs text-slate-500">Kul entries</p>
              <p className="text-2xl font-bold text-slate-800">{Object.keys(balances).length}</p>
            </div>
          </div>
        </Card>
      </div>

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
        <Card><EmptyState icon={BookOpen} title="Koi baqaya nahi" message={search ? 'Search se kuch nahi mila.' : 'Filhal kisi customer ka koi baqaya nahi. Jab Billing se khata par bill karoge, yahan dikhega.'} /></Card>
      ) : (
        <div className="space-y-2">
          {filtered.map(({ customer, balance }) => (
            <button
              key={customer.id}
              onClick={() => void openCustomer(customer)}
              className="w-full text-left rounded-xl bg-white border-2 border-slate-100 p-4 hover:border-amber-300 hover:shadow-sm transition-all flex items-center gap-4"
            >
              <div className="w-11 h-11 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-lg flex-shrink-0">
                {(customer.name || customer.phone || '?').charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-800 truncate">{customer.name || 'Naam nahi'}</p>
                <p className="text-sm text-slate-500 flex items-center gap-1"><Phone size={11} /> {customer.phone}</p>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-xs text-slate-500">Baqaya</p>
                <p className="text-lg font-bold text-amber-600">{formatMoney(balance, settings)}</p>
              </div>
              <ChevronRight size={18} className="text-slate-300 flex-shrink-0" />
            </button>
          ))}
        </div>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} size="xl" title={selected ? (selected.name || selected.phone) : ''}>
        {selected && (
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1 text-sm text-slate-600"><Phone size={13} /> {selected.phone}</span>
              <Badge color="amber">Baqaya: {formatMoney(balances[selected.id]?.balance || 0, settings)}</Badge>
              {selected.credit_limit && Number(selected.credit_limit) > 0 && (
                <Badge color="blue">Limit: {formatMoney(Number(selected.credit_limit), settings)}</Badge>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={openPay}><ArrowDownCircle size={14} /> Payment Received</Button>
              <Button variant="outline" size="sm" onClick={sendWhatsApp}><MessageCircle size={14} /> WhatsApp Reminder</Button>
              <Button variant="outline" size="sm" onClick={printStatement}><Printer size={14} /> Print Statement</Button>
            </div>

            <div>
              <h4 className="font-semibold text-slate-800 mb-2">Ledger</h4>
              {entriesLoading ? (
                <div className="flex justify-center py-6"><Spinner size={22} /></div>
              ) : ledgerRows.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-6">Koi entry nahi.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-sm min-w-[500px]">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Date</th>
                        <th className="text-left px-3 py-2 font-medium">Description</th>
                        <th className="text-right px-3 py-2 font-medium">Udhaar</th>
                        <th className="text-right px-3 py-2 font-medium">Jama</th>
                        <th className="text-right px-3 py-2 font-medium">Baqaya</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerRows.map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{new Date(r.date).toLocaleDateString('en-GB')}</td>
                          <td className="px-3 py-2 text-slate-700">{r.description}</td>
                          <td className="px-3 py-2 text-right text-red-600">{r.debit ? formatMoney(r.debit, settings) : '—'}</td>
                          <td className="px-3 py-2 text-right text-emerald-600">{r.credit ? formatMoney(r.credit, settings) : '—'}</td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-800">{formatMoney(r.running, settings)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title="Payment Received" size="sm">
        {selected && (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
              <p className="text-xs text-amber-700">Current Baqaya</p>
              <p className="text-xl font-bold text-amber-800">{formatMoney(balances[selected.id]?.balance || 0, settings)}</p>
            </div>
            <Input label="Amount received" type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="e.g. 500" />
            <Select label="Method" options={PAY_OPTIONS} value={payMethod} onChange={e => setPayMethod(e.target.value as PaymentMethod)} />
            <Input label="Notes (optional)" value={payNotes} onChange={e => setPayNotes(e.target.value)} placeholder="e.g. aadha payment" />
            {payError && <p className="text-sm text-red-500">{payError}</p>}
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setPayModalOpen(false)}>Cancel</Button>
              <Button onClick={() => void submitPayment()} loading={saving}>Save Payment</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}