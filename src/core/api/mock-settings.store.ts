import { create } from 'zustand';
import { defaultEndpointsConfig, type EndpointMode } from './endpoints.config';

interface MockSettingsState {
  latencyMs: number;
  forcedErrorCode: string | null;
  endpointModes: Record<string, EndpointMode>;
  setLatencyMs: (ms: number) => void;
  setForcedErrorCode: (code: string | null) => void;
  setEndpointMode: (endpointId: string, mode: EndpointMode) => void;
  setAllEndpointModes: (mode: EndpointMode) => void;
  resetEndpointsToDefault: () => void;
}

function buildDefaultModes(): Record<string, EndpointMode> {
  return Object.fromEntries(
    Object.entries(defaultEndpointsConfig).map(([id, def]) => [id, def.mode])
  );
}

export const useMockSettingsStore = create<MockSettingsState>((set, get) => ({
  latencyMs: 0,
  forcedErrorCode: null,
  endpointModes: buildDefaultModes(),

  setLatencyMs: (latencyMs) => set({ latencyMs }),
  setForcedErrorCode: (forcedErrorCode) => set({ forcedErrorCode }),
  setEndpointMode: (endpointId, mode) =>
    set({ endpointModes: { ...get().endpointModes, [endpointId]: mode } }),
  setAllEndpointModes: (mode) => {
    const ids = Object.keys({ ...buildDefaultModes(), ...get().endpointModes });
    set({ endpointModes: Object.fromEntries(ids.map((id) => [id, mode])) });
  },
  resetEndpointsToDefault: () =>
    set({ endpointModes: buildDefaultModes(), forcedErrorCode: null, latencyMs: 0 }),
}));
