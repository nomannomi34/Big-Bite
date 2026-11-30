import { useState, useEffect, useCallback } from 'react';
import { Plus, Users, Clock, CalendarPlus, CheckCircle, X, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Button, Modal, Input, Select, Textarea, Badge, EmptyState, Spinner, Card } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { RestaurantTable, Reservation, TableStatus } from '@/lib/types';

export function TableManagement() {
  const { staff } = useAuth();
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTable, setEditingTable] = useState<RestaurantTable | null>(null);
  const [addingTable, setAddingTable] = useState(false);
  const [reservationTable, setReservationTable] = useState<RestaurantTable | null>(null);
  const [showReservations, setShowReservations] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const { data: t } = await supabase.from('restaurant_tables').select('*').order('table_number');
    const { data: r } = await supabase.from('reservations').select('*, table_id(*)').eq('status', 'confirmed').order('reserved_for');
    setTables((t || []) as RestaurantTable[]);
    setReservations((r || []) as Reservation[]);
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const updateStatus = async (tableId: string, status: TableStatus) => {
    await supabase.from('restaurant_tables').update({ status, updated_at: new Date().toISOString() }).eq('id', tableId);
    loadData();
  };

  const deleteTable = async (tableId: string) => {
    await supabase.from('restaurant_tables').delete().eq('id', tableId);
    loadData();
  };

  const statusColor = (status: TableStatus) => {
    if (status === 'free') return { bg: 'bg-emerald-50', border: 'border-emerald-300', badge: 'green' as const, label: 'Free' };
    if (status === 'occupied') return { bg: 'bg-amber-50', border: 'border-amber-300', badge: 'amber' as const, label: 'Occupied' };
    return { bg: 'bg-blue-50', border: 'border-blue-300', badge: 'blue' as const, label: 'Reserved' };
  };

  const isAdmin = staff?.role === 'admin';

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Table Management"
        subtitle="Tap a table to view or change its status"
        action={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowReservations(true)}>
              <CalendarPlus size={16} /> Reservations
            </Button>
            {isAdmin && <Button size="sm" onClick={() => setAddingTable(true)}><Plus size={16} /> Add Table</Button>}
            <Button variant="ghost" size="sm" onClick={loadData}><RefreshCw size={16} /></Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {tables.map(table => {
          const sc = statusColor(table.status);
          return (
            <Card key={table.id} className={`p-5 ${sc.bg} ${sc.border} border-2 cursor-pointer hover:shadow-md transition-all`}>
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="text-lg font-bold text-slate-800">{table.name || `Table ${table.table_number}`}</p>
                  <div className="flex items-center gap-1 text-xs text-slate-500 mt-1">
                    <Users size={12} /> {table.seats} seats
                  </div>
                </div>
                <Badge color={sc.badge}>{sc.label}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => updateStatus(table.id, 'free')} className="px-2 py-1 rounded text-xs bg-emerald-500 text-white hover:bg-emerald-600 transition-colors">Free</button>
                <button onClick={() => updateStatus(table.id, 'occupied')} className="px-2 py-1 rounded text-xs bg-amber-500 text-white hover:bg-amber-600 transition-colors">Occupied</button>
                <button onClick={() => setReservationTable(table)} className="px-2 py-1 rounded text-xs bg-blue-500 text-white hover:bg-blue-600 transition-colors">Reserve</button>
                {isAdmin && <button onClick={() => setEditingTable(table)} className="px-2 py-1 rounded text-xs bg-slate-200 text-slate-600 hover:bg-slate-300 transition-colors">Edit</button>}
              </div>
            </Card>
          );
        })}
      </div>

      {tables.length === 0 && <EmptyState icon={Users} title="No tables yet" message="Add your restaurant tables to get started" />}

      {(addingTable || editingTable) && (
        <TableFormModal table={editingTable} onClose={() => { setAddingTable(false); setEditingTable(null); }} onSaved={loadData} />
      )}
      {reservationTable && (
        <ReservationModal table={reservationTable} onClose={() => setReservationTable(null)} onSaved={loadData} />
      )}
      {showReservations && (
        <ReservationsModal reservations={reservations} onClose={() => setShowReservations(false)} onChanged={loadData} />
      )}
    </div>
  );
}

function TableFormModal({ table, onClose, onSaved }: { table: RestaurantTable | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(table?.name || '');
  const [seats, setSeats] = useState(table?.seats || 4);
  const [number, setNumber] = useState(table?.table_number || 1);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    if (table) {
      await supabase.from('restaurant_tables').update({ name, seats, table_number: number, updated_at: new Date().toISOString() }).eq('id', table.id);
    } else {
      await supabase.from('restaurant_tables').insert({ name, seats, table_number: number, status: 'free', pos_x: 0, pos_y: 0 });
    }
    setSaving(false); onClose(); onSaved();
  };

  return (
    <Modal open onClose={onClose} title={table ? 'Edit Table' : 'Add Table'}>
      <div className="space-y-4">
        <Input label="Table Number" type="number" value={number} onChange={e => setNumber(Number(e.target.value))} />
        <Input label="Table Name (optional)" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Window Table" />
        <Input label="Seats" type="number" value={seats} onChange={e => setSeats(Number(e.target.value))} />
        <div className="flex gap-3 justify-end pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} loading={saving}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}

function ReservationModal({ table, onClose, onSaved }: { table: RestaurantTable; onClose: () => void; onSaved: () => void }) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [reservedFor, setReservedFor] = useState(new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await supabase.from('reservations').insert({ table_id: table.id, customer_name: customerName, customer_phone: customerPhone, party_size: partySize, reserved_for: new Date(reservedFor).toISOString(), notes });
    await supabase.from('restaurant_tables').update({ status: 'reserved', updated_at: new Date().toISOString() }).eq('id', table.id);
    setSaving(false); onClose(); onSaved();
  };

  return (
    <Modal open onClose={onClose} title={`Reserve ${table.name || `Table ${table.table_number}`}`}>
      <div className="space-y-4">
        <Input label="Customer Name" value={customerName} onChange={e => setCustomerName(e.target.value)} />
        <Input label="Phone" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Party Size" type="number" value={partySize} onChange={e => setPartySize(Number(e.target.value))} />
          <Input label="Date & Time" type="datetime-local" value={reservedFor} onChange={e => setReservedFor(e.target.value)} />
        </div>
        <Textarea label="Notes" value={notes} onChange={e => setNotes(e.target.value)} rows={2} />
        <div className="flex gap-3 justify-end pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} loading={saving}>Confirm Reservation</Button>
        </div>
      </div>
    </Modal>
  );
}

function ReservationsModal({ reservations, onClose, onChanged }: { reservations: Reservation[]; onClose: () => void; onChanged: () => void }) {
  const handleSeat = async (res: Reservation) => {
    await supabase.from('reservations').update({ status: 'seated' }).eq('id', res.id);
    if (res.table_id) await supabase.from('restaurant_tables').update({ status: 'occupied' }).eq('id', res.table_id);
    onChanged();
  };
  const handleCancel = async (res: Reservation) => {
    await supabase.from('reservations').update({ status: 'cancelled' }).eq('id', res.id);
    if (res.table_id) await supabase.from('restaurant_tables').update({ status: 'free' }).eq('id', res.table_id);
    onChanged();
  };

  return (
    <Modal open onClose={onClose} title="Reservations" size="lg">
      {reservations.length === 0 ? (
        <EmptyState icon={CalendarPlus} title="No active reservations" />
      ) : (
        <div className="space-y-3">
          {reservations.map(res => (
            <Card key={res.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium text-slate-800">{res.customer_name} ({res.party_size} ppl)</p>
                <p className="text-sm text-slate-500">{res.customer_phone}</p>
                <p className="text-xs text-slate-400 mt-1 flex items-center gap-1"><Clock size={12} /> {new Date(res.reserved_for).toLocaleString()}</p>
                {res.notes && <p className="text-xs text-slate-500 mt-1">{res.notes}</p>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => handleSeat(res)}><CheckCircle size={14} /> Seat</Button>
                <Button size="sm" variant="danger" onClick={() => handleCancel(res)}><X size={14} /> Cancel</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Modal>
  );
}
