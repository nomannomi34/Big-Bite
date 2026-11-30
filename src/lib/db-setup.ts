import { supabase } from './supabase';

export async function checkTablesExist(): Promise<boolean> {
  try {
    const { error } = await supabase.from('settings').select('id').limit(1);
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('does not exist') || msg.includes('relation') || msg.includes('schema') || msg.includes('404')) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function executeSchema(): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/exec_sql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      return { ok: false, error: 'Cannot run schema automatically. Please run the SQL file manually in Supabase.' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}
