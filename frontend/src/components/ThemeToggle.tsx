import { Moon, Sun } from "lucide-react";
import { useTheme } from "../lib/theme";

export default function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "تبديل إلى الوضع الفاتح" : "تبديل إلى الوضع الداكن"}
      className="tj-tap inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--tj-border)] px-3 py-1.5 text-sm text-[color:var(--tj-text)] hover:bg-black/5"
    >
      {dark ? <Sun size={16} /> : <Moon size={16} />}
      <span className="hidden sm:inline">{dark ? "فاتح" : "داكن"}</span>
    </button>
  );
}
