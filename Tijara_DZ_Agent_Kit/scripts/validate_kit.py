#!/usr/bin/env python3
"""Documentation/kit consistency validator; not an application security certification."""
from pathlib import Path
import json, sys
root = Path(__file__).resolve().parents[1]
required = ['AGENT_ENTRYPOINT.md', 'README.md', 'KIT_MANIFEST.json', 'specs/00_PRODUCT_VISION.md', 'specs/01_ARCHITECTURE_AND_TENANCY.md', 'specs/02_STOREFRONT_FUNNEL_STUDIO.md', 'specs/03_CATALOG_AND_PRICING.md', 'specs/04_ORDERS_INVENTORY_SHIPPING.md', 'specs/05_RETURNS_CRM_FINANCE.md', 'specs/06_MCP_WEBHOOKS_INTEGRATIONS.md', 'specs/07_SECURITY_SUBSCRIPTIONS_OWNER.md', 'specs/08_DESIGN_SYSTEM.md', 'specs/09_MOTION_SPECIFICATION.md', 'specs/10_TESTING_ACCEPTANCE.md', 'specs/11_DECISION_REGISTER.md', 'specs/12_SPATIAL_MOTION_SOURCE.md', 'prompts/00_REPOSITORY_AUDIT.md', 'prompts/01_FOUNDATION_AND_TENANCY.md', 'prompts/02_STOREFRONT_AND_FUNNELS.md', 'prompts/03_CATALOG_AND_CHECKOUT.md', 'prompts/04_ORDERS_INVENTORY_SHIPPING.md', 'prompts/05_RETURNS_CRM_FINANCE.md', 'prompts/06_MCP_AND_WEBHOOKS.md', 'prompts/07_SECURITY_OWNER_SUBSCRIPTIONS.md', 'prompts/08_DESIGN_AND_MOTION_POLISH.md', 'prompts/09_RELEASE_GATE.md', 'templates/MOTION_REQUEST_TEMPLATE.md', 'templates/MILESTONE_HANDOFF.md']
missing = [p for p in required if not (root / p).is_file()]
errors = []
try:
    manifest = json.loads((root / "KIT_MANIFEST.json").read_text(encoding="utf-8"))
except Exception as exc:
    manifest = {}
    errors.append(f"invalid KIT_MANIFEST.json: {exc}")
if manifest:
    if manifest.get("version") != manifest.get("kit_version"):
        errors.append("version and kit_version must match")
    if manifest.get("version") != "1.2.0":
        errors.append("expected kit version 1.2.0")
    policy = manifest.get("policy", {})
    if policy.get("ui_icons") != "lucide-react-only":
        errors.append("ui_icons policy must be lucide-react-only")
    if policy.get("phase_gate") != "auto":
        errors.append("phase_gate policy must be auto")
    if "specs/12_SPATIAL_MOTION_SOURCE.md" not in manifest.get("specifications", []):
        errors.append("motion source missing from manifest specifications")
    if "prompts/09_RELEASE_GATE.md" not in manifest.get("execution_order", []):
        errors.append("release gate missing from execution_order")
if missing: errors.append("missing files: " + ", ".join(missing))
text = "\n".join((root / p).read_text(encoding="utf-8") for p in required if (root / p).is_file() and p.endswith((".md", ".json")))
for token in ["D-050", "D-051", "D-052", "D-053", "D-054"]:
    if token not in text: errors.append(f"missing decision {token}")
if "lucide-react" not in text: errors.append("Lucide React policy not documented")
if "GA4" not in text or "TikTok Events API" not in text: errors.append("marketing tracking integrations incomplete")
if errors:
    print("FAIL:")
    print("\n".join(f"- {e}" for e in errors))
    sys.exit(1)
print(f"PASS: {len(required)} required files, manifest, version, policies, and decisions are consistent.")
print("Documentation check only; not an application/security certification.")
