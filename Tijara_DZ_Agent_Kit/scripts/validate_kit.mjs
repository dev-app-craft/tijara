#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  "AGENT_ENTRYPOINT.md",
  "README.md",
  "KIT_MANIFEST.json",
  "specs/00_PRODUCT_VISION.md",
  "specs/01_ARCHITECTURE_AND_TENANCY.md",
  "specs/02_STOREFRONT_FUNNEL_STUDIO.md",
  "specs/03_CATALOG_AND_PRICING.md",
  "specs/04_ORDERS_INVENTORY_SHIPPING.md",
  "specs/05_RETURNS_CRM_FINANCE.md",
  "specs/06_MCP_WEBHOOKS_INTEGRATIONS.md",
  "specs/07_SECURITY_SUBSCRIPTIONS_OWNER.md",
  "specs/08_DESIGN_SYSTEM.md",
  "specs/09_MOTION_SPECIFICATION.md",
  "specs/10_TESTING_ACCEPTANCE.md",
  "specs/11_DECISION_REGISTER.md",
  "specs/12_SPATIAL_MOTION_SOURCE.md",
  "prompts/00_REPOSITORY_AUDIT.md",
  "prompts/01_FOUNDATION_AND_TENANCY.md",
  "prompts/02_STOREFRONT_AND_FUNNELS.md",
  "prompts/03_CATALOG_AND_CHECKOUT.md",
  "prompts/04_ORDERS_INVENTORY_SHIPPING.md",
  "prompts/05_RETURNS_CRM_FINANCE.md",
  "prompts/06_MCP_AND_WEBHOOKS.md",
  "prompts/07_SECURITY_OWNER_SUBSCRIPTIONS.md",
  "prompts/08_DESIGN_AND_MOTION_POLISH.md",
  "prompts/09_RELEASE_GATE.md",
  "templates/MOTION_REQUEST_TEMPLATE.md",
  "templates/MILESTONE_HANDOFF.md"
];
const errors = [];
const missing = required.filter(p => !fs.existsSync(path.join(root,p)));
if (missing.length) errors.push(`missing files: ${missing.join(', ')}`);
let manifest = {};
try { manifest = JSON.parse(fs.readFileSync(path.join(root,'KIT_MANIFEST.json'),'utf8')); }
catch (e) { errors.push(`invalid KIT_MANIFEST.json: ${e.message}`); }
if (manifest.version !== manifest.kit_version) errors.push('version and kit_version must match');
if (manifest.version !== '1.2.0') errors.push('expected kit version 1.2.0');
if (manifest.policy?.ui_icons !== 'lucide-react-only') errors.push('ui_icons policy must be lucide-react-only');
if (manifest.policy?.phase_gate !== 'auto') errors.push('phase_gate policy must be auto');
if (!manifest.specifications?.includes('specs/12_SPATIAL_MOTION_SOURCE.md')) errors.push('motion source missing from manifest specifications');
if (!manifest.execution_order?.includes('prompts/09_RELEASE_GATE.md')) errors.push('release gate missing from execution_order');
const docs = required.filter(p => /\.(md|json)$/.test(p) && fs.existsSync(path.join(root,p))).map(p => fs.readFileSync(path.join(root,p),'utf8')).join('\n');
for (const token of ['D-050','D-051','D-052','D-053','D-054']) if (!docs.includes(token)) errors.push(`missing decision ${token}`);
if (!docs.includes('lucide-react')) errors.push('Lucide React policy not documented');
if (!docs.includes('GA4') || !docs.includes('TikTok Events API')) errors.push('marketing tracking integrations incomplete');
if (errors.length) { console.error('FAIL:\n- '+errors.join('\n- ')); process.exit(1); }
console.log(`PASS: ${required.length} required files, manifest, version, policies, and decisions are consistent.`);
console.log('Documentation check only; not an application/security certification.');
