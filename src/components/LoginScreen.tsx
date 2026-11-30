import { useState } from 'react';
import { Lock, Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth';

export function LoginScreen() {
  const { login } = useAuth();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 4) {
      setError('PIN must be at least 4 digits');
      return;
    }
    setError('');
    setLoading(true);
    const result = await login(pin);
    setLoading(false);
    if (!result.ok) {
      setError(result.error || 'Login failed');
      setPin('');
    }
  };

  const handleDigit = (digit: string) => {
    if (pin.length < 8) setPin(pin + digit);
  };

  const handleClear = () => setPin(pin.slice(0, -1));

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500 mb-4">
            <Lock className="text-slate-900" size={28} />
          </div>
          <h1 className="text-2xl font-bold text-white">Restaurant POS</h1>
          <p className="text-slate-400 mt-1 text-sm">Enter your PIN to sign in</p>
        </div>

        <div className="bg-slate-800 rounded-2xl p-6 shadow-2xl">
          <div className="mb-4">
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="w-full text-center text-2xl tracking-[0.5em] bg-slate-900 text-white rounded-xl py-3 border border-slate-700 focus:border-amber-500 focus:outline-none"
              inputMode="numeric"
              maxLength={8}
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm mb-4 px-2">
              <AlertCircle size={16} />
              {error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            {['1','2','3','4','5','6','7','8','9'].map(d => (
              <button
                key={d}
                onClick={() => handleDigit(d)}
                className="bg-slate-700 hover:bg-slate-600 text-white text-xl font-semibold rounded-xl py-4 transition-colors active:scale-95"
              >
                {d}
              </button>
            ))}
            <button
              onClick={handleClear}
              className="bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-xl py-4 transition-colors active:scale-95 text-sm font-medium"
            >
              Clear
            </button>
            <button
              onClick={() => handleDigit('0')}
              className="bg-slate-700 hover:bg-slate-600 text-white text-xl font-semibold rounded-xl py-4 transition-colors active:scale-95"
            >
              0
            </button>
            <button
              onClick={handleSubmit}
              disabled={loading || pin.length < 4}
              className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-900 rounded-xl py-4 transition-colors active:scale-95 font-bold"
            >
              {loading ? <Loader2 className="animate-spin mx-auto" size={20} /> : 'OK'}
            </button>
          </div>

          <p className="text-center text-xs text-slate-500 mt-6">
            Default admin PIN: <span className="text-amber-400 font-mono">1234</span>
          </p>
        </div>
      </div>
    </div>
  );
}
