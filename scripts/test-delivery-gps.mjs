// Simulation de la tâche réelle, sans appareil, réseau ni données réelles.
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const src = fs.readFileSync(
  (process.argv[2] ?? "C:/IBXpressMobile") + "/src/features/driver/tracking.ts",
  "utf8",
);
let now = 200000,
  stored,
  task,
  options,
  owner = "A",
  permission = true;
const log = [],
  closed = new Set();
let starts = 0,
  network = true,
  renewals = 0;
let foreground = false,
  service = false,
  settings = false,
  listener;
const app = {
  currentState: "active",
  addEventListener: (_, fn) => {
    listener = fn;
    return { remove() {} };
  },
};
const point = () => ({ timestamp: now, coords: { latitude: 1, longitude: 2, accuracy: 5, speed: 4 } });
const modules = {
  react: {},
  "../../api/client": {
    apiGet: async () => {
      renewals++;
      return { ids: ["m"] };
    },
  },
  "../auth/accessToken": { getAccessToken: async () => "test" },
  "../auth/AuthProvider": {},
  "react-native": {
    AppState: app,
    Platform: { OS: "android" },
    Linking: {
      openSettings: async () => {
        settings = true;
        listener("background");
        foreground = true;
        listener("active");
      },
    },
    Alert: { alert: (_, __, buttons) => buttons[permission ? 1 : 0].onPress?.() },
  },
  "expo-location": {
    getForegroundPermissionsAsync: async () => ({ granted: foreground, canAskAgain: false }),
    hasServicesEnabledAsync: async () => service,
    enableNetworkProviderAsync: async () => {
      service = true;
    },
    isBackgroundLocationAvailableAsync: async () => true,
    getCurrentPositionAsync: async () => point(),
    Accuracy: { High: 6 },
    getBackgroundPermissionsAsync: async () => ({ granted: permission }),
    hasStartedLocationUpdatesAsync: async () => !!options,
    startLocationUpdatesAsync: async (_, o) => {
      starts++;
      options = o;
    },
    stopLocationUpdatesAsync: async () => {
      options = null;
    },
  },
  "expo-task-manager": {
    isAvailableAsync: async () => true,
    isTaskDefined: () => false,
    defineTask: (_, fn) => {
      task = fn;
    },
  },
  "expo-secure-store": {
    getItemAsync: () => stored,
    setItemAsync: (_, s) => {
      stored = s;
    },
    deleteItemAsync: () => {
      stored = null;
    },
  },
  "../../api/supabase": {
    getSupabaseClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: owner } } } }) },
    }),
  },
  "../../api/driver": {
    declareDriverLocation: async () => {},
    postDriverLocation: async (id) => {
      if (closed.has(id)) throw { status: 409 };
      if (!network) throw Error("offline");
      log.push(id);
      return { recorded: true };
    },
  },
};
const api = {};
new Function(
  "require",
  "exports",
  "Date",
  ts.transpile(src, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }),
)((name) => modules[name], api, { now: () => now });
const sample = (ms = 8000, extra = {}) => {
  now += ms;
  return task({
    data: {
      locations: [
        { timestamp: now, coords: { latitude: 1, longitude: 2, accuracy: 5, speed: 4 }, ...extra },
      ],
    },
  });
};
await api.track("A", []);
assert.ok(!options);
permission = false;
await assert.rejects(api.readyPosition());
await assert.rejects(api.track("A", ["m"]));
assert.ok(!options);
permission = true;
assert.ok(await api.readyPosition());
assert.ok(service && settings && foreground);
await api.track("A", ["m", "m", "n"]);
await api.track("A", ["m", "n"]);
assert.equal(starts, 1);
assert.ok(options.foregroundService.notificationTitle);
assert.equal(options.foregroundService.killServiceOnDestroy, true);
app.currentState = "background";
await sample();
await sample(1000);
assert.deepEqual(log, ["m", "n"]);
assert.ok(!stored.includes("latitude"));
await sample(9000, { mocked: true });
await sample(8000, { timestamp: 0 });
assert.equal(log.length, 2);
await api.finishTracking("m");
await sample(8000, { coords: { latitude: 1, longitude: 2, accuracy: 600 } });
assert.ok(options);
assert.equal(log.length, 2);
await sample(45000, { coords: { latitude: 1, longitude: 2, accuracy: 180 } });
assert.deepEqual(log, ["m", "n", "n"]);
await sample();
assert.equal(log.length, 3);
closed.add("n");
await sample(45000);
assert.ok(!options && !stored);
app.currentState = "active";
await api.track("A", ["m"]);
owner = "B";
await sample();
assert.ok(!options && !stored);
await api.track("B", ["m"]);
await sample(121000);
assert.ok(!options && !stored);
assert.equal(log.length, 3);
await api.track("B", ["m"]);
await api.finishTracking("m");
await sample();
assert.equal(log.length, 3);
assert.ok(!options && !stored);
await api.track("B", ["m"]);
await sample(99000, { coords: { latitude: 1, longitude: 2, accuracy: 500 } });
assert.equal(renewals, 1);
network = false;
await sample(24000);
assert.ok(options);
assert.match(api.gpsSnapshot(), /Transmission/);
network = true;
await sample(8000);
assert.equal(log.length, 4);
await api.finishTracking("m");
assert.ok(!options);
console.log(
  "OK simulation GPS, refus, notification, arrière-plan, filtrage, multi-mission, clôture, changement de compte, expiration.",
);
