const ALL = "*";

/* Mirrors backend ROLE_PERMISSIONS (common/access.py); the server remains the source of truth. */
export const ROLE_PERMISSIONS: Record<string, Set<string>> = {
  owner: new Set([ALL]),
  manager: new Set([
    "store.read", "store.update", "staff.read", "staff.invite", "audit.read",
    "catalog.read", "catalog.write", "orders.read", "orders.write", "orders.confirm",
    "orders.edit", "orders.ship", "inventory.read", "inventory.write", "shipping.read",
    "shipping.manage", "returns.read", "returns.write", "returns.inspect", "returns.approve",
    "customers.read", "customers.write", "customers.merge", "reviews.read", "reviews.moderate",
    "finance.read", "settlements.read", "settlements.write", "reports.read",
    "webhooks.read", "webhooks.write", "funnels.read", "funnels.write", "funnels.publish",
    "marketing.read", "marketing.write", "subscription.read", "subscription.manage", "mcp.read", "mcp.write", "mcp.approve",
  ]),
  order_staff: new Set([
    "store.read", "catalog.read", "orders.read", "orders.write", "orders.confirm",
    "orders.edit", "orders.ship", "shipping.read", "returns.read", "returns.write",
    "customers.read", "customers.write", "reviews.read", "reports.read",
  ]),
  inventory_staff: new Set([
    "store.read", "catalog.read", "catalog.write", "inventory.read", "inventory.write",
    "orders.read", "returns.read", "returns.inspect", "shipping.read",
  ]),
  finance: new Set([
    "store.read", "orders.read", "finance.read", "finance.manage", "settlements.read",
    "settlements.write", "reports.read", "returns.read", "returns.approve",
    "reviews.read", "subscription.read", "subscription.manage",
  ]),
  viewer: new Set([
    "store.read", "catalog.read", "orders.read", "inventory.read", "shipping.read",
    "returns.read", "reviews.read", "reports.read", "funnels.read", "webhooks.read", "marketing.read",
    "subscription.read",
  ]),
};

export function can(role: string | null | undefined, perm: string): boolean {
  if (!role) return false;
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.has(ALL) || perms.has(perm);
}
