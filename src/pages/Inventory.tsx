import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Package, Pencil, Plus, Trash2, Truck } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Spinner, Textarea } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { InventoryItem, Supplier } from '@/lib/types';

const UNIT_OPTIONS = [
  { value: 'kg', label: 'kg' },
  { value: 'g', label: 'g' },
  { value: 'liter', label: 'Liter' },
  { value: 'ml', label: 'ml' },
  { value: 'pcs', label: 'Pieces' },
  { value: 'dozen', label: 'Dozen' },
  { value: 'box', label: 'Box' },
];

export function Inventory() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'stock' | 'suppliers'>('stock');

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemUnit, setItemUnit] = useState('kg');
  const [itemQty, setItemQty] = useState('');
  const [itemLow, setItemLow] = useState('');
  const [itemSupplierId, setItemSupplierId] = useState('');

  // Stock adjust modal
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [adjustType, setAdjustType] = useState<'in' | 'out'>('in');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  // Supplier modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: itemData }, { data: supplierData }] = await Promise.all([
      supabase.from('inventory_items').select('*').order('name'),
      supabase.from('suppliers').select('*').order('name'),
    ]);
    setItems((itemData || []) as InventoryItem[]);
    setSuppliers((supplierData || []) as Supplier[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const supplierById = Object.fromEntries(suppliers.map(s => [s.id, s]));
  const lowStockItems = items.filter(i => i.low_stock_threshold && i.quantity <= i.low_stock_threshold);

  // Item CRUD
  const openAddItem = () => {
    setEditingItem(null);
    setItemName(''); setItemUnit('kg'); setItemQty(''); setItemLow(''); setItemSupplierId('');
    setItemModalOpen(true);
  };
  const openEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setItemName(item.name); setItemUnit(item.unit); setItemQty(String(item.quantity));
    setItemLow(item.low_stock_threshold ? String(item.low_stock_threshold) : '');
    setItemSupplierId(item.supplier_id || '');
    setItemModalOpen(true);
  };
  const saveItem = async () => {
    if (!itemName.trim()) return;
    setSaving(true);
    const payload = {
      name: itemName.trim(), unit: itemUnit, quantity: Number(itemQty) || 0,
      low_stock_threshold: itemLow ? Number(itemLow) : null,
      supplier_id: itemSupplierId || null, updated_at: new Date().toISOString(),
    };
    if (editingItem) {
      await supabase.from('inventory_items').update(payload).eq('id', editingItem.id);
    } else {
      await supabase.from('inventory_items').insert(payload);
    }
    setSaving(false); setItemModalOpen(false); void load();
  };
  const deleteItem = async (item: InventoryItem) => {
    if (!confirm(`Delete "${item.name}"?`)) return;
    await supabase.from('inventory_items').delete().eq('id', item.id);
    void load();
  };

  // Stock adjust
  const openAdjust = (item: InventoryItem, type: 'in' | 'out') => {
    setAdjustItem(item); setAdjustType(type); setAdjustQty(''); setAdjustNote('');
    setAdjustModalOpen(true);
  };
  const saveAdjust = async () => {
    if (!adjustItem || !adjustQty) return;
    setSaving(true);
    const qty = Number(adjustQty);
    const newQty = adjustType === 'in' ? adjustItem.quantity + qty : Math.max(0, adjustItem.quantity - qty);
    await supabase.from('inventory_items').update({ quantity: newQty, updated_at: new Date().toISOString() }).eq('id', adjustItem.id);
    await supabase.from('inventory_transactions').insert({
      inventory_item_id: adjustItem.id, type: adjustType, quantity: qty, notes: adjustNote,
    });
    setSaving(false); setAdjustModalOpen(false); void load();
  };

  // Supplier CRUD
  const openAddSupplier = () => {
    setEditingSupplier(null);
    setSupplierName(''); setSupplierPhone(''); setSupplierEmail(''); setSupplierAddress(''); setSupplierNotes('');
    setSupplierModalOpen(true);
  };
  const openEditSupplier = (s: Supplier) => {
    setEditingSupplier(s);
    setSupplierName(s.name); setSupplierPhone(s.phone || ''); setSupplierEmail(s.email || '');
    setSupplierAddress(s.address || ''); setSupplierNotes(s.notes || '');
    setSupplierModalOpen(true);
  };
  const saveSupplier = async () => {
    if (!supplierName.trim()) return;
    setSaving(true);
    const payload = { name: supplierName.trim(), phone: supplierPhone, email: supplierEmail, address: supplierAddress, notes: supplierNotes, updated_at: new Date().toISOString() };
    if (editingSupplier) {
      await supabase.from('suppliers').update(payload).eq('id', editingSupplier.id);
    } else {
      await supabase.from('suppliers').insert(payload);
    }
    setSaving(false); setSupplierModalOpen(false); void load();
  };
  const deleteSupplier = async (s: Supplier) => {
    if (!confirm(`Delete "${s.name}"?`)) return;
    await supabase.from('suppliers').delete().eq('id', s.id);
    void load();
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Inventory Management"
        subtitle="Track stock levels, low-stock alerts, and suppliers"
        action={tab === 'stock' ? <Button onClick={openAddItem}><Plus size={16} /> Add Item</Button> : <Button onClick={openAddSupplier}><Plus size={16} /> Add Supplier</Button>}
      />

      {lowStockItems.length > 0 && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-semibold text-amber-800 text-sm">Low Stock Alert!</p>
            <p className="text-amber-700 text-sm">{lowStockItems.map(i => i.name).join(', ')} — yeh items low stock mein hain.</p>
          </div>
        </div>
      )}

      <div className="flex gap-2 mb-5">
        <button onClick={() => setTab('stock')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'stock' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Package size={14} /> Stock</button>
        <button onClick={() => setTab('suppliers')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'suppliers' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Truck size={14} /> Suppliers</button>
      </div>

      {tab === 'stock' ? (
        items.length === 0 ? (
          <Card><EmptyState icon={Package} title="No inventory items" message="Add your first item to start tracking stock." /></Card>
        ) : (
          <Card className="overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Item</th>
                  <th className="text-left px-5 py-3 font-medium">Stock</th>
                  <th className="text-left px-5 py-3 font-medium">Low Stock At</th>
                  <th className="text-left px-5 py-3 font-medium">Supplier</th>
                  <th className="text-right px-5 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map(item => {
                  const isLow = item.low_stock_threshold && item.quantity <= item.low_stock_threshold;
                  return (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-medium text-slate-800">{item.name}</td>
                      <td className="px-5 py-3">
                        <span className={`font-semibold ${isLow ? 'text-red-600' : 'text-slate-700'}`}>{item.quantity} {item.unit}</span>
                        {isLow && <Badge color="red" className="ml-2">Low</Badge>}
                      </td>
                      <td className="px-5 py-3 text-slate-500">{item.low_stock_threshold ? `${item.low_stock_threshold} ${item.unit}` : '—'}</td>
                      <td className="px-5 py-3 text-slate-500">{supplierById[item.supplier_id || '']?.name || '—'}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => openAdjust(item, 'in')}>+ Stock In</Button>
                          <Button size="sm" variant="outline" onClick={() => openAdjust(item, 'out')}>- Stock Out</Button>
                          <Button size="sm" variant="ghost" onClick={() => openEditItem(item)}><Pencil size={13} /></Button>
                          <Button size="sm" variant="ghost" onClick={() => void deleteItem(item)}><Trash2 size={13} className="text-red-500" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )
      ) : (
        suppliers.length === 0 ? (
          <Card><EmptyState icon={Truck} title="No suppliers added" message="Add your first supplier." /></Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {suppliers.map(s => (
              <Card key={s.id} className="p-5">
                <div className="flex justify-between items-start mb-2">
                  <h3 className="font-semibold text-slate-800">{s.name}</h3>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEditSupplier(s)}><Pencil size={13} /></Button>
                    <Button size="sm" variant="ghost" onClick={() => void deleteSupplier(s)}><Trash2 size={13} className="text-red-500" /></Button>
                  </div>
                </div>
                {s.phone && <p className="text-sm text-slate-500">📞 {s.phone}</p>}
                {s.email && <p className="text-sm text-slate-500">✉️ {s.email}</p>}
                {s.address && <p className="text-sm text-slate-500">📍 {s.address}</p>}
                {s.notes && <p className="text-sm text-slate-400 mt-2 italic">{s.notes}</p>}
              </Card>
            ))}
          </div>
        )
      )}

      {/* Item Modal */}
      <Modal open={itemModalOpen} onClose={() => setItemModalOpen(false)} title={editingItem ? 'Edit Item' : 'Add Inventory Item'}>
        <div className="space-y-4">
          <Input label="Item name" value={itemName} onChange={e => setItemName(e.target.value)} placeholder="e.g. Chicken, Flour, Oil" />
          <div className="grid grid-cols-2 gap-4">
            <Select label="Unit" value={itemUnit} onChange={e => setItemUnit(e.target.value)} options={UNIT_OPTIONS} />
            <Input label="Current quantity" type="number" min={0} value={itemQty} onChange={e => setItemQty(e.target.value)} placeholder="0" />
          </div>
          <Input label="Low stock alert at" type="number" min={0} value={itemLow} onChange={e => setItemLow(e.target.value)} placeholder="e.g. 5 (alert jab 5 se kam ho)" />
          <Select label="Supplier (optional)" value={itemSupplierId} onChange={e => setItemSupplierId(e.target.value)} options={[{ value: '', label: '-- None --' }, ...suppliers.map(s => ({ value: s.id, label: s.name }))]} />
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setItemModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveItem()} loading={saving} disabled={!itemName.trim()}>{editingItem ? 'Update' : 'Add'} Item</Button>
          </div>
        </div>
      </Modal>

      {/* Adjust Modal */}
      <Modal open={adjustModalOpen} onClose={() => setAdjustModalOpen(false)} title={`Stock ${adjustType === 'in' ? 'In' : 'Out'} — ${adjustItem?.name}`} size="sm">
        <div className="space-y-4">
          <Input label={`Quantity to ${adjustType === 'in' ? 'add' : 'remove'} (${adjustItem?.unit})`} type="number" min={0} value={adjustQty} onChange={e => setAdjustQty(e.target.value)} placeholder="0" />
          <Input label="Note (optional)" value={adjustNote} onChange={e => setAdjustNote(e.target.value)} placeholder="e.g. New delivery from supplier" />
          <p className="text-sm text-slate-500">Current stock: <strong>{adjustItem?.quantity} {adjustItem?.unit}</strong></p>
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={() => setAdjustModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveAdjust()} loading={saving} disabled={!adjustQty}>Confirm</Button>
          </div>
        </div>
      </Modal>

      {/* Supplier Modal */}
      <Modal open={supplierModalOpen} onClose={() => setSupplierModalOpen(false)} title={editingSupplier ? 'Edit Supplier' : 'Add Supplier'}>
        <div className="space-y-4">
          <Input label="Supplier name" value={supplierName} onChange={e => setSupplierName(e.target.value)} placeholder="e.g. Ali Brothers" />
          <Input label="Phone" value={supplierPhone} onChange={e => setSupplierPhone(e.target.value)} placeholder="03xx-xxxxxxx" />
          <Input label="Email (optional)" value={supplierEmail} onChange={e => setSupplierEmail(e.target.value)} placeholder="supplier@email.com" />
          <Input label="Address (optional)" value={supplierAddress} onChange={e => setSupplierAddress(e.target.value)} placeholder="City, area" />
          <Textarea label="Notes (optional)" rows={2} value={supplierNotes} onChange={e => setSupplierNotes(e.target.value)} placeholder="Koi additional info" />
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setSupplierModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveSupplier()} loading={saving} disabled={!supplierName.trim()}>{editingSupplier ? 'Update' : 'Add'} Supplier</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
