import { redirect } from 'next/navigation';

// The login screen now lives at the site root; keep old links/bookmarks working.
export default async function SignInRedirect({ searchParams }: { searchParams: Promise<{ redirect?: string }> }) {
  const { redirect: target } = await searchParams;
  redirect(target ? `/?redirect=${encodeURIComponent(target)}` : '/');
}
