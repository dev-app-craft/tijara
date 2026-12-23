import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, errorMessage } from "../lib/api";
import BlockRenderer, { type Block, type Tokens } from "../components/BlockRenderer";

type PublicPage = {
  store: { id: number; name: string; slug: string; currency: string };
  page: { slug: string; title: string; version: number; noindex: boolean };
  template: string;
  tokens: Tokens;
  blocks: Block[];
  custom_html: string;
  custom_css: string;
  link: { product: { id: number; name: string; slug: string } | null };
};

export default function PageView() {
  const { slug, pageSlug } = useParams();
  const [data, setData] = useState<PublicPage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<PublicPage>(`/api/v1/storefront/${slug}/pages/${pageSlug}`)
      .then((d) => {
        setData(d);
        if (d.page.title) document.title = d.page.title;
      })
      .catch((e) => setError(errorMessage(e)));
  }, [slug, pageSlug]);

  if (error) return <div className="min-h-screen flex items-center justify-center p-6 text-[color:var(--tj-text-secondary)]">{error}</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center p-6 text-[color:var(--tj-text-secondary)]">جارٍ التحميل…</div>;

  return (
    <div className="min-h-screen" style={{ background: data.tokens?.colors?.bg || "#fff" }}>
      <style>{data.custom_css}</style>
      <header className="border-b" style={{ borderColor: data.tokens?.colors?.surface }}>
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-bold" style={{ color: data.tokens?.colors?.text }}>{data.store.name}</span>
          {data.link.product && <span className="text-sm" style={{ color: data.tokens?.colors?.primary }}>{data.link.product.name}</span>}
        </div>
      </header>
      <div className="max-w-5xl mx-auto">
        <BlockRenderer blocks={data.blocks} tokens={data.tokens} />
        {data.custom_html && (
          <div className="px-5 py-6" style={{ color: data.tokens?.colors?.text }} dangerouslySetInnerHTML={{ __html: data.custom_html }} />
        )}
      </div>
      <footer className="py-8 text-center text-xs" style={{ color: data.tokens?.colors?.muted }}>
        {data.store.name} · Tijara DZ
      </footer>
    </div>
  );
}
