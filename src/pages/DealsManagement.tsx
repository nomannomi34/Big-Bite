import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Spinner } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import type { Deal, DealItem, DealItemOption, Settings } from '@/lib/types';

export function DealsManagement() {
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealItems, setDealItems] = useState<DealItem[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Deal modal
  const [dealModalOpen, setDealModalOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [dealNumber, setDealNumber] = useState('');
  const [dealName, setDealName] = useState('');
  const [dealPrice, setDealPrice] = useState('');
  const [dealImage, setDealImage] = useState('');
  const [dealItemRows, setDealItemRows] = useState<{
    item_name: string;
    default_option: string;
    is_changeable: boolean;
    options: DealItemOption[];
  }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: dealsData }, { data: itemsData }, s] = await Promise.all([
      supabase.from('deals').select('*').order('deal_number'),
      supabase.from('deal_items').select('*').order('display_order'),
      getSettings(),
    ]);
    setDeals((dealsData || []) as Deal[]);
    setDealItems((itemsData || []) as DealItem[]);
    setSettings(s);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const itemsForDeal = (dealId: string) => dealItems.filter(i => i.deal_id === dealId);

  const openAdd = () => {
    setEditingDeal(null);
    const nextNum = deals.length > 0 ? Math.max(...deals.map(d => d.deal_number)) + 1 : 1;
    setDealNumber(String(nextNum));
    setDealName(''); setDealPrice(''); setDealImage('');
    setDealItemRows([{ item_name: '', default_option: '', is_changeable: false, options: [] }]);
    setDealModalOpen(true);
  };

  const openEdit = (deal: Deal) => {
    setEditingDeal(deal);
    setDealNumber(String(deal.deal_number));
    setDealName(deal.name || '');
    setDealPrice(String(deal.base_price));
    setDealImage(deal.image_url || '');
    const items = itemsForDeal(deal.id);
    setDealItemRows(items.length > 0 ? items.map(i => ({
      item_name: i.item_name,
      default_option: i.default_option,
      is_changeable: i.is_changeable,
      options: Array.isArray(i.options) ? i.options : [],
    })) : [{ item_name: '', default_option: '', is_changeable: false, options: [] }]);
    setDealModalOpen(true);
  };

  const addItemRow = () => setDealItemRows(r => [...r, { item_name: '', default_option: '', is_changeable: false, options: [] }]);
  const removeItemRow = (idx: number) => setDealItemRows(r => r.filter((_, i) => i !== idx));

  const updateItemRow = (idx: number, field: string, value: unknown) => {
    setDealItemRows(r => r.map((row, i) => i === idx ? { ...row, [field]: value } : row));
  };

  const addOption = (itemIdx: number) => {
    setDealItemRows(r => r.map((row, i) => i === itemIdx ? {
      ...row, options: [...row.options, { label: '', extra_price: 0 }]
    } : row));
  };

  const updateOption = (itemIdx: number, optIdx: number, field: 'label' | 'extra_price', value: string) => {
    setDealItemRows(r => r.map((row, i) => i === itemIdx ? {
      ...row,
      options: row.options.map((opt, oi) => oi === optIdx ? { ...opt, [field]: field === 'extra_price' ? Number(value) : value } : opt)
    } : row));
  };

  const removeOption = (itemIdx: number, optIdx: number) => {
    setDealItemRows(r => r.map((row, i) => i === itemIdx ? {
      ...row, options: row.options.filter((_, oi) => oi !== optIdx)
    } : row));
  };

  const saveDeal = async () => {
    const price = parseFloat(dealPrice);
    if (!dealNumber || isNaN(price)) return;
    setSaving(true);

    let dealId = editingDeal?.id;
    const payload = {
      deal_number: parseInt(dealNumber),
      name: dealName || null,
      base_price: price,
      image_url: dealImage,
      available: true,
      display_order: parseInt(dealNumber),
      updated_at: new Date().toISOString(),
    };

    if (editingDeal) {
      await supabase.from('deals').update(payload).eq('id', editingDeal.id);
    } else {
      const { data } = await supabase.from('deals').insert(payload).select().single();
      dealId = data?.id;
    }

    if (dealId) {
      await supabase.from('deal_items').delete().eq('deal_id', dealId);
      const validRows = dealItemRows.filter(r => r.item_name.trim());
      if (validRows.length > 0) {
        await supabase.from('deal_items').insert(validRows.map((r, idx) => ({
          deal_id: dealId,
          item_name: r.item_name.trim(),
          default_option: r.default_option.trim(),
          is_changeable: r.is_changeable,
          options: r.is_changeable ? r.options.filter(o => o.label.trim()) : [],
          display_order: idx,
        })));
      }
    }

    setSaving(false);
    setDealModalOpen(false);
    void load();
  };

  const toggleAvailable = async (deal: Deal) => {
    await supabase.from('deals').update({ available: !deal.available, updated_at: new Date().toISOString() }).eq('id', deal.id);
    void load();
  };

  const deleteDeal = async (deal: Deal) => {
    if (!confirm(`Deal #${deal.deal_number} delete karo?`)) return;
    await supabase.from('deal_items').delete().eq('deal_id', deal.id);
    await supabase.from('deals').delete().eq('id', deal.id);
    void load();
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Deals Management"
        subtitle="Restaurant deals aur customizable items manage karo"
        action={<Button onClick={openAdd}><Plus size={16} /> Add Deal</Button>}
      />

      {deals.length === 0 ? (
        <Card><EmptyState icon={Tag} title="Koi deal nahi hai" message="Pehli deal add karo." /></Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {deals.map(deal => {
            const items = itemsForDeal(deal.id);
            return (
              <Card key={deal.id} className="overflow-hidden">
                {deal.image_url && (
                  <img src={deal.image_url} alt={`Deal ${deal.deal_number}`} className="w-full h-32 object-cover" />
                )}
                <div className="p-4">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <span className="text-2xl font-black text-amber-500">#{deal.deal_number}</span>
                      {deal.name && <p className="text-sm font-semibold text-slate-700">{deal.name}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => void toggleAvailable(deal)}>
                        <Badge color={deal.available ? 'green' : 'red'}>{deal.available ? 'Active' : 'Off'}</Badge>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 mb-3">
                    {items.map(item => (
                      <div key={item.id} className="flex items-center gap-2 text-sm text-slate-600">
                        <span className="text-amber-500">•</span>
                        <span>{item.item_name}</span>
                        {item.default_option && <span className="text-slate-400">({item.default_option})</span>}
                        {item.is_changeable && <span className="text-xs bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded">changeable</span>}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xl font-bold text-slate-800">{formatMoney(deal.base_price, settings)}</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(deal)}><Pencil size={14} /></Button>
                      <Button size="sm" variant="ghost" onClick={() => void deleteDeal(deal)}><Trash2 size={14} className="text-red-500" /></Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Deal Modal */}
      <Modal open={dealModalOpen} onClose={() => setDealModalOpen(false)} title={editingDeal ? `Edit Deal #${editingDeal.deal_number}` : 'Add New Deal'}>
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Deal Number" type="number" value={dealNumber} onChange={e => setDealNumber(e.target.value)} placeholder="1" />
            <Input label="Base Price (Rs)" type="number" value={dealPrice} onChange={e => setDealPrice(e.target.value)} placeholder="1500" />
          </div>
          <Input label="Deal Name (optional)" value={dealName} onChange={e => setDealName(e.target.value)} placeholder="e.g. Family Deal, Value Meal" />
          <Input label="Image URL (optional)" value={dealImage} onChange={e => setDealImage(e.target.value)} placeholder="https://..." />

          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-semibold text-slate-700">Deal Items</label>
              <Button variant="outline" size="sm" onClick={addItemRow}><Plus size={12} /> Add Item</Button>
            </div>

            <div className="space-y-4">
              {dealItemRows.map((row, idx) => (
                <div key={idx} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-amber-600 w-5">{idx + 1}.</span>
                    <input
                      value={row.item_name}
                      onChange={e => updateItemRow(idx, 'item_name', e.target.value)}
                      placeholder="Item naam (e.g. Tikka Pizza)"
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                    <button onClick={() => removeItemRow(idx)} className="text-slate-300 hover:text-red-500"><Trash2 size={14} /></button>
                  </div>

                  <div className="flex items-center gap-2 ml-7">
                    <input
                      value={row.default_option}
                      onChange={e => updateItemRow(idx, 'default_option', e.target.value)}
                      placeholder="Default size/option (e.g. Med, 1.5L)"
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="ml-7 flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`changeable-${idx}`}
                      checked={row.is_changeable}
                      onChange={e => updateItemRow(idx, 'is_changeable', e.target.checked)}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <label htmlFor={`changeable-${idx}`} className="text-sm text-slate-600">Customer change kar sakta hai?</label>
                  </div>

                  {row.is_changeable && (
                    <div className="ml-7 space-y-2">
                      <p className="text-xs text-slate-500 font-medium">Options (jo customer choose kar sakta hai):</p>
                      {row.options.map((opt, optIdx) => (
                        <div key={optIdx} className="flex gap-2 items-center">
                          <input
                            value={opt.label}
                            onChange={e => updateOption(idx, optIdx, 'label', e.target.value)}
                            placeholder="Option (e.g. Small, Large, 2.25L)"
                            className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                          />
                          <input
                            value={opt.extra_price}
                            onChange={e => updateOption(idx, optIdx, 'extra_price', e.target.value)}
                            type="number"
                            placeholder="Extra Rs (0 = free)"
                            className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                          />
                          <button onClick={() => removeOption(idx, optIdx)} className="text-slate-300 hover:text-red-500"><Trash2 size={12} /></button>
                        </div>
                      ))}
                      <button onClick={() => addOption(idx)} className="text-xs text-amber-600 hover:underline flex items-center gap-1"><Plus size={12} /> Option add karo</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-3 justify-end pt-2 border-t border-slate-100">
            <Button variant="outline" onClick={() => setDealModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveDeal()} loading={saving} disabled={!dealPrice}>{editingDeal ? 'Update' : 'Add'} Deal</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
