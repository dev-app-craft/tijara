import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ShoppingBag } from "lucide-react";
import { api, errorMessage } from "../lib/api";

type StoreData = {
  store: { id: number; name: string; slug: string; currency: string; settings: Record<string, any> };
  categories: { id: number; name: string; slug: string }[];
  products: { id: number; name: string; slug: string; price: string; compare_at_price?: string | null; status: string; media?: { url: string }[] }[];
};

export default function Storefront() {
  const { slug } = useParams();
  const [data, setData] = useState<StoreData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<StoreData>(`/api/v1/storefront/${slug}`)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [slug]);

  if (error) return <div className="min-h-screen flex items-center justify-center text-[color:var(--tj-text-secondary)]">{error}</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center text-[color:var(--tj-text-secondary)]">جارٍ التحميل…</div>;

  return (
    <div className="min-h-screen bg-white" dir="rtl">
      <header className="border-b border-[color:var(--tj-border)]">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-lg text-[color:var(--tj-text)]"><ShoppingBag className="text-[color:var(--tj-accent-strong)]" size={20} /> {data.store.name}</div>
          <div className="flex gap-2 overflow-x-auto">
            {data.categories.map((c) => <span key={c.id} className="text-xs rounded-full bg-black/5 px-3 py-1 text-[color:var(--tj-text-secondary)] whitespace-nowrap">{c.name}</span>)}
          </div>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-8">
        {data.products.length === 0 ? (
          <p className="text-center text-[color:var(--tj-text-secondary)] py-16">لا توجد منتجات منشورة بعد.</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {data.products.map((p) => (
              <Link key={p.id} to={`/s/${slug}/p/prod-${p.slug}`} onClick={(e) => e.preventDefault()} className="group block rounded-xl border border-[color:var(--tj-border)] overflow-hidden hover:shadow-md transition">
                <div className="aspect-square bg-black/5 overflow-hidden">
                  {p.media?.[0]?.url ? <img src={p.media[0].url} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition" /> : <div className="w-full h-full flex items-center justify-center text-[color:var(--tj-text-secondary)]"><ShoppingBag size={28} /></div>}
                </div>
                <div className="p-3">
                  <p className="text-sm font-medium text-[color:var(--tj-text)] line-clamp-2">{p.name}</p>
                  <p className="mt-1 font-bold text-[color:var(--tj-accent-strong)]">{p.price} {data.store.currency}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
