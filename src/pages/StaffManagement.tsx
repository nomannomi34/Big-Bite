import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, LogIn, LogOut, Pencil, Phone, Plus, Trash2, UserCog, Users } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { formatMoney, getSettings } from '@/lib/settings';
import type { Attendance, Settings, Staff, StaffRole } from '@/lib/types';

const ROLE_OPTIONS: { value: StaffRole; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'waiter', label: 'Waiter' },
  { value: 'cashier', label: 'Cashier' },
];

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function StaffManagement() {
  const { staff: currentStaff } = useAuth();
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'staff' | 'attendance'>('staff');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('waiter');
  const [pin, setPin] = useState('');
  const [phone, setPhone] = useState('');
  const [salary, setSalary] = useState('');
  const [shiftStart, setShiftStart] = useState('');
  const [shiftEnd, setShiftEnd] = useState('');

  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [openSessions, setOpenSessions] = useState<Record<string, Attendance | undefined>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: staffData }, restaurantSettings] = await Promise.all([
      supabase.from('staff').select('*').order('created_at'),
      getSettings(),
    ]);
    setStaffList((staffData || []) as Staff[]);
    setSettings(restaurantSettings);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const loadOpenSessions = useCallback(async () => {
    const { data } = await supabase.from('attendance').select('*').is('clock_out', null);
    const map: Record<string, Attendance | undefined> = {};
    (data as Attendance[] || []).forEach(a => { map[a.staff_id] = a; });
    setOpenSessions(map);
  }, []);

  useEffect(() => { void loadOpenSessions(); }, [loadOpenSessions]);

  const loadAttendance = useCallback(async (dateStr: string) => {
    setAttendanceLoading(true);
    const start = new Date(dateStr); start.setHours(0, 0, 0, 0);
    const end = new Date(dateStr); end.setHours(23, 59, 59, 999);
    const { data } = await supabase.from('attendance').select('*').gte('clock_in', start.toISOString()).lte('clock_in', end.toISOString()).order('clock_in', { ascending: false });
    setAttendance((data || []) as Attendance[]);
    setAttendanceLoading(false);
  }, []);

  useEffect(() => { if (tab === 'attendance') void loadAttendance(attendanceDate); }, [tab, attendanceDate, loadAttendance]);

  const staffById = useMemo(() => Object.fromEntries(staffList.map(s => [s.id, s])), [staffList]);

  const openAddModal = () => {
    setEditing(null);
    setName(''); setRole('waiter'); setPin(''); setPhone(''); setSalary(''); setShiftStart(''); setShiftEnd('');
    setModalOpen(true);
  };

  const openEditModal = (member: Staff) => {
    setEditing(member);
    setName(member.name); setRole(member.role); setPin(member.pin); setPhone(member.phone || '');
    setSalary(member.salary ? String(member.salary) : ''); setShiftStart(member.shift_start || ''); setShiftEnd(member.shift_end || '');
    setModalOpen(true);
  };

  const save = async () => {
    if (!name.trim() || !/^\d{4}$/.test(pin)) return;
    setSaving(true);
    const payload = {
      name: name.trim(), role, pin, phone, salary: salary ? Number(salary) : 0,
      shift_start: shiftStart, shift_end: shiftEnd, updated_at: new Date().toISOString(),
    };
    if (editing) {
      await supabase.from('staff').update(payload).eq('id', editing.id);
    } else {
      await supabase.from('staff').insert({ ...payload, active: true });
    }
    setSaving(false);
    setModalOpen(false);
    void load();
  };

  const toggleActive = async (member: Staff) => {
    if (member.id === currentStaff?.id) { alert("You can't deactivate your own account while logged in."); return; }
    await supabase.from('staff').update({ active: !member.active, updated_at: new Date().toISOString() }).eq('id', member.id);
    void load();
  };

  const removeStaff = async (member: Staff) => {
    if (member.id === currentStaff?.id) { alert("You can't remove your own account while logged in."); return; }
    if (!confirm(`Remove ${member.name}? Their attendance history will be kept.`)) return;
    await supabase.from('staff').delete().eq('id', member.id);
    void load();
  };

  const clockIn = async (staffId: string) => {
    const { data } = await supabase.from('attendance').insert({ staff_id: staffId, clock_in: new Date().toISOString() }).select().single();
    if (data) setOpenSessions(current => ({ ...current, [staffId]: data as Attendance }));
    if (tab === 'attendance') void loadAttendance(attendanceDate);
  };

  const clockOut = async (staffId: string) => {
    const session = openSessions[staffId];
    if (!session) return;
    await supabase.from('attendance').update({ clock_out: new Date().toISOString() }).eq('id', session.id);
    setOpenSessions(current => ({ ...current, [staffId]: undefined }));
    if (tab === 'attendance') void loadAttendance(attendanceDate);
  };

  const durationLabel = (a: Attendance) => {
    const start = new Date(a.clock_in).getTime();
    const end = a.clock_out ? new Date(a.clock_out).getTime() : Date.now();
    const minutes = Math.max(0, Math.round((end - start) / 60000));
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}h ${mins}m`;
  };

  if (loading) return <div className="p-8 flex justify-center"><Spinner size={32} /></div>;

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Staff Management"
        subtitle="Manage staff, roles, salary, and attendance"
        action={tab === 'staff' ? <Button onClick={openAddModal}><Plus size={16} /> Add Staff</Button> : undefined}
      />

      <div className="flex gap-2 mb-5">
        <button onClick={() => setTab('staff')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'staff' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Users size={14} /> Staff</button>
        <button onClick={() => setTab('attendance')} className={`rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 ${tab === 'attendance' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Calendar size={14} /> Attendance</button>
      </div>

      {tab === 'staff' ? (
        staffList.length === 0 ? (
          <Card><EmptyState icon={UserCog} title="No staff added yet" message="Add your first staff member to get started." /></Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {staffList.map(member => {
              const clockedIn = !!openSessions[member.id];
              return (
                <Card key={member.id} className="p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold">{member.name.charAt(0).toUpperCase()}</div>
                      <div>
                        <p className="font-semibold text-slate-800">{member.name}</p>
                        <Badge color={member.role === 'admin' ? 'purple' : member.role === 'cashier' ? 'blue' : 'amber'}>{member.role}</Badge>
                      </div>
                    </div>
                    {!member.active && <Badge color="red">Inactive</Badge>}
                  </div>
                  <div className="space-y-1.5 text-sm text-slate-600 mb-4">
                    {member.phone && <p className="flex items-center gap-2"><Phone size={13} className="text-slate-400" /> {member.phone}</p>}
                    <p className="flex items-center gap-2"><Calendar size={13} className="text-slate-400" /> Joined {formatDate(member.created_at)}</p>
                    {member.salary > 0 && <p className="flex items-center gap-2"><span className="text-slate-400 w-[13px] text-center text-xs">Rs</span> {formatMoney(member.salary, settings)}/month</p>}
                    {(member.shift_start || member.shift_end) && <p className="flex items-center gap-2"><Clock size={13} className="text-slate-400" /> {member.shift_start || '--'} - {member.shift_end || '--'}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {clockedIn ? (
                      <Button size="sm" variant="outline" onClick={() => void clockOut(member.id)}><LogOut size={13} /> Clock out</Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => void clockIn(member.id)}><LogIn size={13} /> Clock in</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openEditModal(member)}><Pencil size={13} /></Button>
                    <Button size="sm" variant="ghost" onClick={() => void toggleActive(member)}>{member.active ? 'Deactivate' : 'Activate'}</Button>
                    <Button size="sm" variant="ghost" onClick={() => void removeStaff(member)}><Trash2 size={13} className="text-red-500" /></Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4 flex items-center gap-2">
            <Calendar size={16} className="text-slate-400" />
            <input type="date" value={attendanceDate} onChange={e => setAttendanceDate(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-2 py-1" />
          </div>
          {attendanceLoading ? (
            <div className="p-8 flex justify-center"><Spinner size={24} /></div>
          ) : attendance.length === 0 ? (
            <EmptyState icon={Clock} title="No attendance records" message="No one clocked in on this date." />
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Staff</th>
                  <th className="text-left px-5 py-3 font-medium">Clock in</th>
                  <th className="text-left px-5 py-3 font-medium">Clock out</th>
                  <th className="text-left px-5 py-3 font-medium">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.map(a => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 font-medium text-slate-800">{staffById[a.staff_id]?.name || 'Unknown'}</td>
                    <td className="px-5 py-3 text-slate-600">{formatDateTime(a.clock_in)}</td>
                    <td className="px-5 py-3 text-slate-600">{a.clock_out ? formatDateTime(a.clock_out) : <span className="text-amber-600">Still working</span>}</td>
                    <td className="px-5 py-3 text-slate-600">{durationLabel(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Staff' : 'Add Staff'}>
        <div className="space-y-4">
          <Input label="Full name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Ahmed Khan" />
          <Select label="Role" value={role} onChange={e => setRole(e.target.value as StaffRole)} options={ROLE_OPTIONS} />
          <Input label="4-digit login PIN" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="e.g. 1234" hint="Staff will use this PIN to log into the POS." />
          <Input label="Phone number (optional)" value={phone} onChange={e => setPhone(e.target.value)} placeholder="03xx-xxxxxxx" />
          <Input label="Monthly salary (Rs, optional)" type="number" min={0} value={salary} onChange={e => setSalary(e.target.value)} placeholder="0" />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Shift start (optional)" type="time" value={shiftStart} onChange={e => setShiftStart(e.target.value)} />
            <Input label="Shift end (optional)" type="time" value={shiftEnd} onChange={e => setShiftEnd(e.target.value)} />
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={() => void save()} loading={saving} disabled={!name.trim() || !/^\d{4}$/.test(pin)}>{editing ? 'Update' : 'Add'} Staff</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
