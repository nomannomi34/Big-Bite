import { PageHeader } from '@/components/Layout';
import { Construction } from 'lucide-react';

export function ComingSoon({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="p-6 lg:p-8">
      <PageHeader title={title} subtitle={subtitle} />
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-amber-100 mb-4">
          <Construction className="text-amber-600" size={36} />
        </div>
        <h3 className="text-lg font-semibold text-slate-700">Coming in the next phase</h3>
        <p className="text-slate-500 mt-1 max-w-md">
          This module is part of the POS build plan and will be ready soon.
          The navigation and app shell are fully working — explore the other sections!
        </p>
      </div>
    </div>
  );
}
