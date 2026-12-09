import { useState, useEffect, type ReactNode } from 'react';
import {
  LayoutGrid, UtensilsCrossed, ReceiptText, BookOpen, ChefHat,
  Boxes, Users, BarChart3, UserCircle, Settings as SettingsIcon,
  LogOut, Menu, X, Tag, Wallet
} from 'lucide-react';
import { useAuth, canAccess } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import type { StaffRole } from '@/lib/types';

export type PageId =
  | 'tables' | 'orders' | 'billing' | 'menu' | 'deals' | 'kds'
  | 'inventory' | 'staff' | 'reports' | 'customers' | 'khata' | 'settings';

interface NavItem {
  id: PageId;
  label: string;
  icon: typeof LayoutGrid;
  module: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'tables', label: 'Tables', icon: LayoutGrid, module: 'tables' },
  { id: 'orders', label: 'Orders', icon: UtensilsCrossed, module: 'orders' },
  { id: 'billing', label: 'Billing', icon: ReceiptText, module: 'billing' },
  { id: 'menu', label: 'Menu', icon: BookOpen, module: 'menu' },
  { id: 'deals', label: 'Deals', icon: Tag, module: 'deals' },  { id: 'kds', label: 'Kitchen', icon: ChefHat, module: 'kds' },
  { id: 'inventory', label: 'Inventory', icon: Boxes, module: 'inventory' },
  { id: 'staff', label: 'Staff', icon: Users, module: 'staff' },
  { id: 'reports', label: 'Reports', icon: BarChart3, module: 'reports' },
  { id: 'customers', label: 'Customers', icon: UserCircle, module: 'customers' },
  { id: 'khata', label: 'Khata', icon: Wallet, module: 'khata' },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, module: 'settings' },
];

const ROLE_LABELS: Record<StaffRole, string> = {
  admin: 'Administrator',
  waiter: 'Waiter',
  cashier: 'Cashier',
};

interface SidebarProps {
  current: PageId;
  onNavigate: (page: PageId) => void;
  restaurantName: string;
  sidebarOpen: boolean;
  onSidebarToggle: (open: boolean) => void;
}

export function Sidebar({ current, onNavigate, restaurantName, sidebarOpen, onSidebarToggle }: SidebarProps) {
  const { staff, logout } = useAuth();
  if (!staff) return null;

  const visibleItems = NAV_ITEMS.filter(item => canAccess(staff.role, item.module));

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => onSidebarToggle(false)}
        />
      )}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 text-slate-700 flex flex-col transition-transform duration-300 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-slate-100">
          <div>
            <h1 className="text-lg font-bold text-pos-primary tracking-tight">{restaurantName || 'POS System'}</h1>
            <p className="text-xs text-slate-500 mt-0.5">Smart Dine POS</p>
          </div>
          <button
            onClick={() => onSidebarToggle(false)}
            className="lg:hidden text-slate-400 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          {visibleItems.map(item => {
            const Icon = item.icon;
            const active = current === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  onSidebarToggle(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  active
                    ? 'bg-pos-primary text-white shadow-md shadow-pos-primary/20'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-pos-primary'
                }`}
              >
                <Icon size={18} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-4 border-t border-slate-800">
          <div className="flex items-center gap-3 px-3 py-2 mb-2">
            <div className="w-9 h-9 rounded-full bg-amber-500 text-slate-900 flex items-center justify-center font-bold text-sm">
              {staff.name.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{staff.name}</p>
              <p className="text-xs text-slate-400">{ROLE_LABELS[staff.role]}</p>
            </div>
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:bg-red-900/40 hover:text-red-300 transition-all"
          >
            <LogOut size={18} />
            Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}

interface LayoutProps {
  current: PageId;
  onNavigate: (page: PageId) => void;
  restaurantName: string;
  children: ReactNode;
}

export function Layout({ current, onNavigate, restaurantName, children }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      <Sidebar
        current={current}
        onNavigate={onNavigate}
        restaurantName={restaurantName}
        sidebarOpen={sidebarOpen}
        onSidebarToggle={setSidebarOpen}
      />
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="lg:hidden flex items-center gap-3 px-4 py-3 bg-white border-b border-slate-200 shadow-sm">
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-slate-600 hover:text-slate-900"
          >
            <Menu size={22} />
          </button>
          <h2 className="text-base font-semibold text-slate-800">{restaurantName || 'POS'}</h2>
        </header>
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-800">{title}</h2>
        {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function useRestaurantName() {
  const [name, setName] = useState('My Restaurant');
  useEffect(() => {
    (async () => {
      const s = await getSettings();
      if (s) setName(s.restaurant_name);
    })();
  }, []);
  return name;
}
