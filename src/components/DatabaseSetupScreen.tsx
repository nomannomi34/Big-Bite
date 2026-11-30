import { useState, useEffect } from 'react';
import { Database, Loader2, AlertTriangle, CheckCircle, Copy } from 'lucide-react';
import { checkTablesExist } from '@/lib/db-setup';
import { SCHEMA_SQL } from '@/lib/schema-sql';

export function DatabaseSetupScreen() {
  const [checking, setChecking] = useState(true);
  const [exists, setExists] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const ok = await checkTablesExist();
      setExists(ok);
      setChecking(false);
    })();
  }, []);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(SCHEMA_SQL);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRetry = async () => {
    setChecking(true);
    const ok = await checkTablesExist();
    setExists(ok);
    setChecking(false);
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="animate-spin text-amber-500 mx-auto mb-4" size={40} />
          <p className="text-slate-400">Checking database...</p>
        </div>
      </div>
    );
  }

  if (exists) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500 mb-4">
            <Database className="text-slate-900" size={28} />
          </div>
          <h1 className="text-2xl font-bold text-white">Database Setup Required</h1>
          <p className="text-slate-400 mt-2">
            Your database tables need to be created before the POS can work.
            This is a one-time setup step.
          </p>
        </div>

        <div className="bg-slate-800 rounded-2xl p-6 shadow-2xl">
          <div className="flex items-start gap-3 mb-5">
            <div className="flex-shrink-0 mt-0.5">
              <AlertTriangle className="text-amber-400" size={20} />
            </div>
            <div className="text-slate-300 text-sm leading-relaxed">
              <p className="font-medium text-white mb-2">How to set up your database:</p>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-400">
                <li>Open your Supabase project dashboard</li>
                <li>Click on <span className="text-amber-400 font-medium">SQL Editor</span> in the left menu</li>
                <li>Click <span className="text-amber-400 font-medium">New Query</span></li>
                <li>Paste the SQL code below (click the Copy button)</li>
                <li>Click <span className="text-amber-400 font-medium">Run</span> to execute it</li>
                <li>Come back here and click <span className="text-amber-400 font-medium">I've run it — check again</span></li>
              </ol>
            </div>
          </div>

          <button
            onClick={handleCopy}
            className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-900 font-semibold rounded-xl py-3 transition-colors mb-4"
          >
            {copied ? <CheckCircle size={18} /> : <Copy size={18} />}
            {copied ? 'Copied!' : 'Copy SQL Code'}
          </button>

          <div className="bg-slate-900 rounded-xl p-4 max-h-48 overflow-y-auto">
            <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap break-all">
              {SCHEMA_SQL.slice(0, 500)}...
            </pre>
          </div>

          <button
            onClick={handleRetry}
            className="w-full mt-4 bg-slate-700 hover:bg-slate-600 text-white font-medium rounded-xl py-3 transition-colors"
          >
            I've run it — check again
          </button>
        </div>
      </div>
    </div>
  );
}
