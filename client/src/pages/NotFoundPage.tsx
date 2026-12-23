import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { Button } from '../components/common/Button.js';

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6">
          <Link to="/" aria-label="Meetly home">
            <BrandLogo tone="light" />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-[16px] border border-[#E2E8F0] bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-[#4F46E5]">404</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#0F172A]">
            Page not found
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            The page you are looking for does not exist or may have been moved.
          </p>
          <div className="mt-6">
            <Link to="/">
              <Button variant="primary">
                <Home className="h-4 w-4" aria-hidden="true" />
                Return home
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
