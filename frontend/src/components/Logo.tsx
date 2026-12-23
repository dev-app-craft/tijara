type Variant = "mark" | "stacked" | "horizontal" | "wordmark";

/*
 * Official logo files live untouched in /public/brand. Each PNG ships with transparent
 * padding, so the visible artwork is scaled inside a clipped box; the artwork itself is
 * never redrawn or cropped on disk.
 * crop aspect + height factor measured from the alpha channel of each original file.
 */
const SPEC: Record<Variant, { src: string; aspect: string; imgHeight: string; alt: string }> = {
  mark: { src: "/brand/tijara-mark.png", aspect: "1379 / 1290", imgHeight: "158.8%", alt: "Tijara.dz" },
  stacked: { src: "/brand/tijara-logo-stacked.png", aspect: "1361 / 1219", imgHeight: "168%", alt: "Tijara.dz" },
  horizontal: { src: "/brand/tijara-logo-horizontal.png", aspect: "3021 / 727", imgHeight: "158.5%", alt: "Tijara.dz" },
  wordmark: { src: "/brand/tijara-wordmark.png", aspect: "2541 / 592", imgHeight: "194.6%", alt: "Tijara.dz" },
};

export default function Logo({ variant = "mark", className = "", label, onLight = false }: { variant?: Variant; className?: string; label?: string; onLight?: boolean }) {
  const spec = SPEC[variant];
  return (
    <span
      className={`tj-logo-clip relative ${onLight ? "tj-logo-onlight" : ""} ${className}`}
      style={{ aspectRatio: spec.aspect }}
      role="img"
      aria-label={label ?? spec.alt}
    >
      <img
        src={spec.src}
        alt=""
        draggable={false}
        style={{ position: "absolute", height: spec.imgHeight, width: "auto", maxWidth: "none", left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}
      />
    </span>
  );
}
