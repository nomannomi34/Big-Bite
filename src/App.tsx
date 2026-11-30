import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Layout, type PageId, useRestaurantName } from '@/components/Layout';
import { LoginScreen } from '@/components/LoginScreen';
import { DatabaseSetupScreen } from '@/components/DatabaseSetupScreen';
import { Dashboard } from '@/pages/Dashboard';
import { Orders } from '@/pages/Orders';
import { Billing } from '@/pages/Billing';
import { MenuManagement } from '@/pages/MenuManagement';
import { DealsManagement } from '@/pages/DealsManagement';
import { SettingsPage } from '@/pages/SettingsPage';
import { StaffManagement } from '@/pages/StaffManagement';
import { KitchenDisplay } from '@/pages/KitchenDisplay';
import { Reports } from '@/pages/Reports';
import { Inventory } from '@/pages/Inventory';
import { Customers } from '@/pages/Customers';
import { Khata } from '@/pages/Khata';
import { checkTablesExist } from '@/lib/db-setup';

function AppContent() {
  const { staff, loading } = useAuth();
  const [page, setPage] = useState<PageId>('tables');
  const [dbReady, setDbReady] = useState<boolean | null>(null);
  const restaurantName = useRestaurantName();

  useEffect(() => {
    (async () => {
      const ok = await checkTablesExist();
      setDbReady(ok);
    })();
  }, []);

  if (dbReady === null) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-amber-500 text-lg animate-pulse">Loading...</div>
      </div>
    );
  }

  if (!dbReady) return <DatabaseSetupScreen />;

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-amber-500 text-lg animate-pulse">Loading...</div>
      </div>
    );
  }

  if (!staff) return <LoginScreen />;

  const renderPage = () => {
    switch (page) {
      case 'tables': return <Dashboard />;
      case 'orders': return <Orders />;
      case 'billing': return <Billing />;
      case 'menu': return <MenuManagement />;
      case 'deals': return <DealsManagement />;
      case 'kds': return <KitchenDisplay />;
      case 'inventory': return <Inventory />;
      case 'staff': return <StaffManagement />;
      case 'reports': return <Reports />;
      case 'customers': return <Customers />;
      case 'khata': return <Khata />;
      case 'settings': return <SettingsPage />;
      default: return <Dashboard />;
    }
  };

  return (
    <Layout current={page} onNavigate={setPage} restaurantName={restaurantName}>
      {renderPage()}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
