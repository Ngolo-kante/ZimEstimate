import type { Metadata } from 'next';
import QuoteCheckClient from './QuoteCheckClient';

export const metadata: Metadata = {
  title: 'Check a builder’s quote | ZimEstimate',
  description: 'Compare a builder’s or hardware store’s quote with Harare supplier listings and catalogue references. See the source and date for each comparison.',
};

export default function QuoteCheckPage() {
  return <QuoteCheckClient />;
}
