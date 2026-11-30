import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle, ChevronDown, ChevronUp, FolderPlus, Image as ImageIcon, Pencil, Plus, Tags, Trash2, Utensils } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Spinner, Textarea } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import type { Category, ItemVariation, MenuItem, Settings } from '@/lib/types';

export function MenuManagement() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [variations, setVariations] = useState<ItemVariation[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeCategory, setActiveCategory] = useState('all');

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [deleteCatId, setDeleteCatId] = useState<string | null>(null);

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [itemVariations, setItemVariations] = useState<{ name: string; price: string }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const [itemsRes, categoriesRes, variationsRes, restaurantSettings] = await Promise.all([
      supabase.from('menu_items').select('*').order('display_order'),
      supabase.from('categories').select('*').order('display_order'),
      supabase.from('item_variations').select('*').order('display_order'),
      getSettings(),
    ]);
    setItems((itemsRes.data || []) as MenuItem[]);
    setCategories((categoriesRes.data || []) as Category[]);
    setVariations((variationsRes.data || []) as ItemVariation[]);
    setSettings(restaurantSettings);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const visibleItems = activeCategory === 'all' ? items : items.filter(i => i.category_id === activeCategory);

  // Category order change
  const moveCat = async (cat: Category, direction: 'up' | 'down') => {
    const idx = categories.findIndex(c => c.id === cat.id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= categories.length) return;
    const other = categories[swapIdx];
    await Promise.all([
      supabase.from('categories').update({ display_order: other.display_order }).eq('id', cat.id),
      supabase.from('categories').update({ display_order: cat.display_order }).eq('id', other.id),
    ]);
    void load();
  };

  const openAddCat = () => { setEditingCat(null); setCatName(''); setCatModalOpen(true); };
  const openEditCat = (cat: Category) => { setEditingCat(cat); setCatName(cat.name); setCatModalOpen(true); };

  const saveCat = async () => {
    if (!catName.trim()) return;
    setBusy(true);
    if (editingCat) {
      await supabase.from('categories').update({ name: catName.trim(), updated_at: new Date().toISOString() }).eq('id', editingCat.id);
    } else {
      await supabase.from('categories').insert({ name: catName.trim(), display_order: categories.length, active: true });
    }
    setBusy(false);
    setCatName('');
    setCatModalOpen(false);
    void load();
  };

  const confirmDeleteCat = async () => {
    if (!deleteCatId) return;
    setBusy(true);
    await supabase.from('categories').delete().eq('id', deleteCatId);
    setBusy(false);
    setDeleteCatId(null);
    void load();
  };

  // Item
  const openAddItem = () => {
    setEditingItem(null);
    setItemName(''); setItemPrice(''); setItemCategoryId(categories[0]?.id || '');
    setItemDescription(''); setItemImageUrl(''); setItemVariations([]);
    setItemModalOpen(true);
  };

  const openEditItem = (item: MenuItem) => {
    setEditingItem(item);
    setItemName(item.name); setItemPrice(String(item.price));
    setItemCategoryId(item.category_id || ''); setItemDescription(item.description || '');
    setItemImageUrl(item.image_url || '');
    setItemVariations(variations.filter(v => v.menu_item_id === item.id).map(v => ({ name: v.name, price: String(v.price) })));
    setItemModalOpen(true);
  };

  const addVariationRow = () => setItemVariations(current => [...current, { name: '', price: '' }]);
  const updateVariationRow = (index: number, field: 'name' | 'price', value: string) => {
    setItemVariations(current => current.map((v, i) => i === index ? { ...v, [field]: value } : v));
  };
  const removeVariationRow = (index: number) => setItemVariations(current => current.filter((_, i) => i !== index));

  const saveItem = async () => {
    const price = parseFloat(itemPrice);
    if (!itemName.trim() || isNaN(price)) return;
    setBusy(true);
    let itemId = editingItem?.id;
    if (editingItem) {
      await supabase.from('menu_items').update({
        name: itemName.trim(), price, category_id: itemCategoryId || null,
        description: itemDescription, image_url: itemImageUrl.trim(), updated_at: new Date().toISOString(),
      }).eq('id', editingItem.id);
    } else {
      const { data } = await supabase.from('menu_items').insert({
        name: itemName.trim(), price, category_id: itemCategoryId || null,
        description: itemDescription, image_url: itemImageUrl.trim(),
        available: true, is_combo: false, display_order: items.length,
      }).select().single();
      itemId = data?.id;
    }
    if (itemId) {
      await supabase.from('item_variations').delete().eq('menu_item_id', itemId);
      const valid = itemVariations.filter(v => v.name.trim() && !isNaN(parseFloat(v.price)));
      if (valid.length > 0) {
        await supabase.from('item_variations').insert(
          valid.map((v, i) => ({ menu_item_id: itemId, name: v.name.trim(), price: parseFloat(v.price), display_order: i }))
        );
      }
    }
    setBusy(false); setItemModalOpen(false); void load();
  };

  const toggleAvailability = async (item: MenuItem) => {
    await supabase.from('menu_items').update({ available: !item.available, updated_at: new Date().toISOString() }).eq('id', item.id);
    void load();
  };

  const deleteItem = async (item: MenuItem) => {
    if (!confirm(`Delete "${item.name}"?`)) return;
    await supabase.from('item_variations').delete().eq('menu_item_id', item.id);
    await supabase.from('menu_items').delete().eq('id', item.id);
    void load();
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader title="Menu Management" subtitle="Categories, items, and price variations" />

      {/* Category order + tabs row */}
      <div className="mb-5 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs text-slate-500 font-medium">Categories:</span>
          {categories.map((cat, idx) => (
            <div key={cat.id} className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
              <button onClick={() => moveCat(cat, 'up')} disabled={idx === 0} className="text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronUp size={13} /></button>
              <button
                onClick={() => setActiveCategory(activeCategory === cat.id ? 'all' : cat.id)}
                className={`text-sm font-medium px-1 ${activeCategory === cat.id ? 'text-amber-600' : 'text-slate-700'}`}
              >{cat.name}</button>
              <button onClick={() => moveCat(cat, 'down')} disabled={idx === categories.length - 1} className="text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronDown size={13} /></button>
              <button onClick={() => openEditCat(cat)} className="text-slate-300 hover:text-blue-500 ml-1"><Pencil size={11} /></button>
              <button onClick={() => setDeleteCatId(cat.id)} className="text-slate-300 hover:text-red-500"><Trash2 size={11} /></button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={openAddCat}><FolderPlus size={13} /> Add Category</Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2 overflow-x-auto">
            <button onClick={() => setActiveCategory('all')} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${activeCategory === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>All items</button>
            {categories.map(category => (
              <button key={category.id} onClick={() => setActiveCategory(category.id)} className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${activeCategory === category.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{category.name}</button>
            ))}
          </div>
          <Button onClick={openAddItem}><Plus size={16} /> Add Menu Item</Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        {visibleItems.length === 0 ? (
          <EmptyState icon={Utensils} title="No menu items yet" message="Add your first item to get started." />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Image</th>
                <th className="text-left px-5 py-3 font-medium">Name</th>
                <th className="text-left px-5 py-3 font-medium">Category</th>
                <th className="text-left px-5 py-3 font-medium">Price</th>
                <th className="text-left px-5 py-3 font-medium">Status</th>
                <th className="text-right px-5 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.map(item => {
                const category = categories.find(c => c.id === item.category_id);
                const itemVars = variations.filter(v => v.menu_item_id === item.id);
                return (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3">
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 flex items-center justify-center border border-slate-200">
                        {item.image_url ? <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" /> : <ImageIcon size={16} className="text-slate-300" />}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-800">
                      {item.name}
                      {itemVars.length > 0 && <span className="ml-2 text-xs text-slate-400">({itemVars.length} sizes)</span>}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{category?.name || '-'}</td>
                    <td className="px-5 py-3 text-slate-600">{formatMoney(Number(item.price), settings)}</td>
                    <td className="px-5 py-3">
                      <button onClick={() => void toggleAvailability(item)}>
                        <Badge color={item.available ? 'green' : 'red'}>{item.available ? 'Available' : 'Out of Stock'}</Badge>
                      </button>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => openEditItem(item)}><Pencil size={14} /></Button>
                        <Button variant="ghost" size="sm" onClick={() => void toggleAvailability(item)}>
                          {item.available ? <Ban size={14} className="text-amber-500" /> : <CheckCircle size={14} className="text-emerald-500" />}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void deleteItem(item)}><Trash2 size={14} className="text-red-500" /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* Category Modal (Add/Edit) */}
      <Modal open={catModalOpen} onClose={() => setCatModalOpen(false)} title={editingCat ? 'Edit Category' : 'Add Category'} size="sm">
        <div className="space-y-4">
          <Input label="Category name" value={catName} onChange={e => setCatName(e.target.value)} placeholder="e.g. Burgers, Pizza, Beverages" />
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveCat()} loading={busy} disabled={!catName.trim()}><Tags size={14} /> Save</Button>
          </div>
        </div>
      </Modal>

      {/* Delete Category Confirm */}
      <Modal open={!!deleteCatId} onClose={() => setDeleteCatId(null)} title="Delete Category" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Is category ko delete karne se items is category se remove ho jayenge (items delete nahi honge, sirf category unassign hogi).</p>
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={() => setDeleteCatId(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void confirmDeleteCat()} loading={busy}>Delete</Button>
          </div>
        </div>
      </Modal>

      {/* Item Modal */}
      <Modal open={itemModalOpen} onClose={() => setItemModalOpen(false)} title={editingItem ? 'Edit Menu Item' : 'Add Menu Item'}>
        <div className="space-y-4">
          <Input label="Name" value={itemName} onChange={e => setItemName(e.target.value)} placeholder="e.g. Chicken Tikka Pizza" />
          <Select label="Category" value={itemCategoryId} onChange={e => setItemCategoryId(e.target.value)} options={[{ value: '', label: '-- None --' }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
          <Input label="Base price (Rs)" type="number" min={0} step="0.01" value={itemPrice} onChange={e => setItemPrice(e.target.value)} placeholder="0.00" />
          <Textarea label="Description (optional)" rows={2} value={itemDescription} onChange={e => setItemDescription(e.target.value)} />
          <div>
            <Input label="Image URL (optional)" value={itemImageUrl} onChange={e => setItemImageUrl(e.target.value)} placeholder="https://example.com/photo.jpg" />
            <p className="text-xs text-slate-400 mt-1">Google Images se photo ka link copy kar ke yahan paste karo.</p>
            {itemImageUrl && (
              <div className="mt-2 w-20 h-20 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                <img src={itemImageUrl} alt="Preview" className="w-full h-full object-cover" onError={e => (e.currentTarget.style.display = 'none')} />
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-slate-700">Price variations (Small/Med/Large etc.)</label>
              <Button variant="outline" size="sm" onClick={addVariationRow}><Plus size={12} /> Add size</Button>
            </div>
            {itemVariations.length === 0 ? (
              <p className="text-xs text-slate-400">Variations nahi hain — sirf base price use hoga.</p>
            ) : (
              <div className="space-y-2">
                {itemVariations.map((v, i) => (
                  <div key={i} className="flex gap-2">
                    <input value={v.name} onChange={e => updateVariationRow(i, 'name', e.target.value)} placeholder="e.g. Small" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <input value={v.price} onChange={e => updateVariationRow(i, 'price', e.target.value)} type="number" placeholder="Price" className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <Button variant="ghost" size="sm" onClick={() => removeVariationRow(i)}><Trash2 size={14} className="text-red-500" /></Button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setItemModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveItem()} loading={busy} disabled={!itemName.trim() || !itemPrice}>{editingItem ? 'Update' : 'Add'} Item</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
