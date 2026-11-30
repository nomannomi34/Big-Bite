import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Staff, StaffRole } from '@/lib/types';

interface AuthState {
  staff: Staff | null;
  login: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  loading: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

const STORAGE_KEY = 'pos_staff_id';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) {
        setLoading(false);
        return;
      }
      const { data } = await supabase
        .from('staff')
        .select('*')
        .eq('id', stored)
        .maybeSingle();
      if (data) {
        setStaff(data as Staff);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
      setLoading(false);
    })();
  }, []);

  const login = async (pin: string) => {
    const { data, error } = await supabase
      .from('staff')
      .select('*')
      .eq('pin', pin)
      .eq('active', true)
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: 'Invalid PIN' };
    setStaff(data as Staff);
    localStorage.setItem(STORAGE_KEY, data.id);
    return { ok: true };
  };

  const logout = () => {
    setStaff(null);
    localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <AuthContext.Provider value={{ staff, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function canAccess(role: StaffRole | undefined, module: string): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  const access: Record<string, StaffRole[]> = {
    tables: ['admin', 'waiter', 'cashier'],
    orders: ['admin', 'waiter', 'cashier'],
    billing: ['admin', 'cashier'],
    menu: ['admin'],
    kds: ['admin', 'waiter'],
    inventory: ['admin'],
    staff: ['admin'],
    reports: ['admin'],
        customers: ['admin', 'cashier'],
    khata: ['admin', 'cashier'],
    settings: ['admin'],
  };
  return access[module]?.includes(role) ?? false;
}
