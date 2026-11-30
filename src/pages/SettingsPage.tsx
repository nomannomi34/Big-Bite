import { useEffect, useState } from 'react';
import { Building2, Check, Percent, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Button, Card, Input, Spinner, Textarea } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { clearSettingsCache, getSettings } from '@/lib/settings';
import type { RestaurantTable, Settings } from '@/lib/types';

export function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [newTableName, setNewTableName] = useState('');

  const load = async () => {
    setLoading(true);
    clearSettingsCache();
    const [s, { data: t }] = await Promise.all([
      getSettings(),
      supabase.from('restaurant_tables').select('*').order('table_number'),
    ]);
    setSettings(s);
    setTables((t || []) as RestaurantTable[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings(current => current ? { ...current, [key]: value } : current);
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    await supabase.from('settings').update({
      restaurant_name: settings.restaurant_name,
      address: settings.address,
      phone: settings.phone,
      tax_percent: settings.tax_percent,
      service_charge_percent: settings.service_charge_percent,
      currency_symbol: settings.currency_symbol,
      receipt_footer: settings.receipt_footer,
      low_stock_alerts: settings.low_stock_alerts,
      updated_at: new Date().toISOString(),
    }).eq('id', 1);
    clearSettingsCache();
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const addTable = async () => {
    const nextNumber = tables.length > 0 ? Math.max(...tables.map(t => t.table_number)) + 1 : 1;
    const { data } = await supabase.from('restaurant_tables').insert({
      table_number: nextNumber, name: newTableName || `Table ${nextNumber}`, seats: 4, status: 'free',
    }).select().single();
    if (data) setTables(current => [...current, data as RestaurantTable]);
    setNewTableName('');
  };

  const removeTable = async (table: RestaurantTable) => {
    if (table.status !== 'free') { alert('This table has an active order. Free it up before removing.'); return; }
    if (!confirm(`Remove ${table.name || `Table ${table.table_number}`}?`)) return;
    await supabase.from('restaurant_tables').delete().eq('id', table.id);
    setTables(current => current.filter(t => t.id !== table.id));
  };

  if (loading || !settings) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8 max-w-3xl">
      <PageHeader title="Settings" subtitle="Restaurant details, billing, and tables" />

      <Card className="p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Building2 size={18} className="text-amber-500" />
          <h3 className="font-semibold text-slate-800">Restaurant details</h3>
        </div>
        <div className="space-y-4">
          <Input label="Restaurant name" value={settings.restaurant_name} onChange={e => set('restaurant_name', e.target.value)} placeholder="e.g. My Restaurant" />
          <Input label="Address" value={settings.address} onChange={e => set('address', e.target.value)} placeholder="e.g. Main Bazaar, Mailsi" />
          <Input label="Phone number" value={settings.phone} onChange={e => set('phone', e.target.value)} placeholder="e.g. 0300-1234567" />
        </div>
      </Card>

      <Card className="p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Percent size={18} className="text-amber-500" />
          <h3 className="font-semibold text-slate-800">Billing</h3>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <Input label="Tax (%)" type="number" min={0} step="0.1" value={settings.tax_percent} onChange={e => set('tax_percent', Number(e.target.value))} />
          <Input label="Service charge (%)" type="number" min={0} step="0.1" value={settings.service_charge_percent} onChange={e => set('service_charge_percent', Number(e.target.value))} />
          <Input label="Currency symbol" value={settings.currency_symbol} onChange={e => set('currency_symbol', e.target.value)} placeholder="Rs" />
        </div>
      </Card>

      <Card className="p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Printer size={18} className="text-amber-500" />
          <h3 className="font-semibold text-slate-800">Receipt</h3>
        </div>
        <Textarea label="Footer message" rows={2} value={settings.receipt_footer} onChange={e => set('receipt_footer', e.target.value)} placeholder="Thank you! Visit again" />
      </Card>

      <Card className="p-6 mb-6">
        <h3 className="font-semibold text-slate-800 mb-4">Dine-in tables</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
          {tables.map(table => (
            <div key={table.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
              <span className="text-sm font-medium text-slate-700">{table.name || `Table ${table.table_number}`}</span>
              <button onClick={() => void removeTable(table)} className="text-slate-300 hover:text-red-500"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={newTableName} onChange={e => setNewTableName(e.target.value)} placeholder="Table name (optional)" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <Button variant="outline" onClick={() => void addTable()}><Plus size={14} /> Add table</Button>
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={() => void save()} loading={saving} size="lg"><Save size={16} /> Save settings</Button>
        {saved && <span className="flex items-center gap-1 text-sm text-emerald-600"><Check size={16} /> Saved</span>}
      </div>
    </div>
  );
}
