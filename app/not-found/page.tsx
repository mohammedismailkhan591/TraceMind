import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="flex min-h-screen flex-col items-center justify-center bg-[var(--page-bg)] p-8 text-[var(--text-primary)]">
      <h1 className="mb-4 text-4xl font-bold">Page Not Found</h1>
      <p className="mb-6 text-lg">Sorry, the page you’re looking for doesn’t exist.</p>
      <Link
        href="/"
        className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
      >
        Return Home
      </Link>
    </section>
  );
}
