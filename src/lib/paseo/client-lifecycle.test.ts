import { expect, mock, test } from "bun:test";
import { PaseoClient } from "./client";
import { MultiHostPaseoClient } from "./multi-host-client";
import { LOCAL_HOST } from "./hosts";

test("une déconnexion pendant le ping annule la reconnexion", async () => {
  const client = new PaseoClient();
  const ping = Promise.withResolvers<void>();
  const connect = mock(async () => ({}));
  Object.assign(client, { state: "connected", connect });
  (client as any).daemon.ping = () => ping.promise;
  const check = client.checkConnectionLiveness(true);
  client.disconnect();
  ping.reject(new Error("hors ligne"));
  await check;
  expect(connect).not.toHaveBeenCalled();
});

test("actualisation explicite du catalogue et prise en compte d'un nouveau modèle annoncé par Paseo", async () => {
  const client = new PaseoClient();
  const fleet = new MultiHostPaseoClient();
  const refresh = mock(async () => ({}));
  const model = { id: "claude-opus-5-6", label: "Opus 5.6", thinkingOptions: [{ id: "high" }] };
  Object.assign(client, { state: "connected" });
  Object.assign((client as any).daemon, {
    refreshProvidersSnapshot: refresh,
    getProvidersSnapshot: async () => ({
      compactSnapshot: { entries: [] },
      entries: [{ provider: "claude", models: refresh.mock.calls.length ? [model] : [] }],
    }),
  });
  fleet.setHosts([{ host: LOCAL_HOST, client }]);
  expect((await fleet.getProvidersSnapshot()).compactSnapshot.entries[0].models).toEqual([]);
  const result = await fleet.asClient().getProvidersSnapshot(true);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(result.compactSnapshot.entries[0].models).toEqual([{ ...model, hostId: LOCAL_HOST.id }]);
  client.disconnect();
});

test("les abonnements sont réutilisés puis libérés au changement de session", async () => {
  const client = new PaseoClient();
  const release = mock(async () => {});
  const observeTimeline = mock(() => ({ ready: Promise.resolve({}), release }));
  Object.assign((client as any).daemon, { observeTimeline });
  await client.setAgentTimelineSubscription(["a"]);
  await client.setAgentTimelineSubscription(["a"]);
  await client.setAgentTimelineSubscription([]);
  expect(observeTimeline).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  client.disconnect();
});

test("les actualisations réutilisent un seul abonnement aux agents attribué par Paseo", async () => {
  const client = new PaseoClient();
  const release = mock(async () => {});
  const entries = [{ agent: { id: "a" } }];
  const observeAgents = mock(() => ({ ready: Promise.resolve({ entries }), release }));
  const fetchAgents = mock(async () => ({ entries }));
  Object.assign((client as any).daemon, { observeAgents, fetchAgents });
  expect((await client.fetchAgents()).entries).toEqual(entries);
  await client.fetchAgents();
  expect(observeAgents).toHaveBeenCalledTimes(1);
  expect(fetchAgents).toHaveBeenCalledTimes(1);
  client.disconnect();
  expect(release).toHaveBeenCalledTimes(1);
});

test("deux listes simultanées partagent le même flux terminal", async () => {
  const client = new PaseoClient();
  const observeTerminal = mock(() => ({
    ready: Promise.resolve({ slot: 7, error: null }),
    subscribe: () => {},
    release: async () => {},
  }));
  Object.assign((client as any).daemon, {
    listTerminals: async () => ({ terminals: [{ id: "term" }] }),
    observeTerminal,
  });
  const results = await Promise.all([client.listTerminals(), client.listTerminals()]);
  expect(results.map(result => result.terminals[0]?.slot)).toEqual([7, 7]);
  expect(observeTerminal).toHaveBeenCalledTimes(1);
  client.disconnect();
});
