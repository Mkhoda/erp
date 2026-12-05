import React from 'react';
import ClientProviders from '@/components/ClientProviders';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <ClientProviders>{children}</ClientProviders>;
}
