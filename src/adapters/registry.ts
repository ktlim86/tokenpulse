import type { AgentAdapter } from "./types.js";

/** Named error returned when a caller asks for an adapter id that is not registered. */
export class UnknownAdapterError extends Error {
  readonly code = "unknown_adapter";

  constructor(adapterId: string) {
    super(`unknown_adapter: ${adapterId}`);
    this.name = "UnknownAdapterError";
  }
}

export type AdapterRegistry = {
  getAdapter(adapterId: string): AgentAdapter;
};

/** Build a registry that looks up adapters by id without switching on ids elsewhere. */
export function createRegistry(adapters: AgentAdapter[]): AdapterRegistry {
  const byId = new Map<string, AgentAdapter>();
  for (const adapter of adapters) {
    byId.set(adapter.id, adapter);
  }
  return {
    getAdapter(adapterId: string): AgentAdapter {
      const adapter = byId.get(adapterId);
      if (adapter === undefined) {
        throw new UnknownAdapterError(adapterId);
      }
      return adapter;
    },
  };
}
