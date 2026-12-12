import { getMcpAuthContext } from "agents/mcp/server";
import type { Owner } from "./notes";

/** Who is calling: set by the /mcp gate in index.ts from the verified token and D1. */
export interface Identity extends Owner {
  role: string;
}

/** The caller's identity inside a tool, resource or prompt handler. */
export function currentIdentity(): Identity {
  const props = getMcpAuthContext()?.props;
  if (!props || typeof props.userId !== "string" || typeof props.orgId !== "string" || typeof props.role !== "string") {
    // Only reachable if /mcp were served without the auth gate: fail closed.
    throw new Error("Not signed in.");
  }
  return { userId: props.userId, orgId: props.orgId, role: props.role };
}

/** Owners created the company, so they count as admins too. */
export function isAdmin(identity: Identity): boolean {
  return identity.role.split(",").some((r) => r.trim() === "admin" || r.trim() === "owner");
}
