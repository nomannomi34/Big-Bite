import { supabase } from './supabase';
import type { Settings } from './types';

let cached: Settings | null = null;

export async function getSettings(): Promise<Settings | null> {
  if (cached) return cached;
  const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
  if (data) {
    cached = data as Settings;
    return cached;
  }
  return null;
}

export function clearSettingsCache() {
  cached = null;
}

export function formatMoney(amount: number, settings?: Settings | null): string {
  const sym = settings?.currency_symbol || 'Rs';
  return `${sym} ${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
