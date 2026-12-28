// @vitest-environment node
import { it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";
import { POST, GET, PATCH } from "@/app/api/raven-photos/route";
const state = vi.hoisted(() => ({
  admin: false,
  public: false,
  db: new Map<string, Buffer>(),
}));
vi.mock("@/lib/auth/session", () => ({
  canAdmin: () => state.admin,
  getCurrentUserAndProfile: async () => ({ user: state.admin, profile: {} }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    storage: {
      getBucket: async () => ({ data: { public: state.public } }),
      from: () => ({
        upload: async (k: string, b: Buffer) => {
          state.db.set(k, b);
          return {};
        },
        list: async (path: string) => ({
          data: [...state.db.keys()]
            .filter((k) => k.startsWith(path + "/"))
            .map((k) => ({ name: k.split("/")[1] })),
        }),
        download: async (k: string) => ({
          data: state.db.has(k)
            ? new Blob([new Uint8Array(state.db.get(k)!)])
            : null,
        }),
        move: async (a: string, b: string) => {
          state.db.set(b, state.db.get(a)!);
          state.db.delete(a);
          return {};
        },
        remove: async (keys: string[]) => {
          state.db.delete(keys[0]);
          return {};
        },
      }),
    },
  }),
}));
const origin = "https://protect30a.org",
  url = origin + "/api/raven-photos";
let n = 0;
const req = (data: object, method = "POST", site = origin, ip = String(++n)) =>
  new Request(url, {
    method,
    headers: {
      origin: site,
      "content-type": "application/json",
      "x-vercel-forwarded-for": ip,
    },
    body: JSON.stringify(data),
  });
const get = (q = "") => GET(new Request(url + "?" + q));
const sample = {
  photo: "",
  lat: 30.386667,
  lng: -86.322778,
  date: "2025-09-15",
  source: "photo",
  trap: "",
  consent: true,
};
beforeEach(async () => {
  state.db.clear();
  state.admin = false;
  state.public = false;
  sample.photo = (
    await sharp({
      create: { width: 380, height: 240, channels: 3, background: "red" },
    })
      .withExif({ IFD0: { Make: "TEST" } })
      .jpeg()
      .toBuffer()
  ).toString("base64");
});
it("prevents publication until approved, strips metadata, hides exact GPS and permits removal", async () => {
  expect((await POST(req(sample))).status).toBe(201);
  const key = [...state.db.keys()][0].split("/")[1];
  expect((await (await get()).json()).items).toEqual([]);
  expect((await get("key=" + key)).status).toBe(404);
  expect((await get("review=pending&key=" + key)).status).toBe(403);
  const change = (action: string) => PATCH(req({ key, action }, "PATCH"));
  expect((await change("publish")).status).toBe(403);
  state.admin = true;
  expect(
    (await (await get("review=pending&key=" + key + "&details=1")).json()).lat,
  ).toBe(sample.lat);
  expect((await change("publish")).status).toBe(200);
  state.admin = false;
  const publicList = await (await get()).json();
  expect(publicList.items[0]).toEqual({
    key,
    date: sample.date,
    lat: 30.385,
    lng: -86.325,
  });
  expect(JSON.stringify(publicList)).not.toContain("386667");
  const jpeg = await get("key=" + key + "&details=1");
  expect(jpeg.headers.get("content-type")).toBe("image/jpeg");
  expect(
    (await sharp(Buffer.from(await jpeg.arrayBuffer())).metadata()).exif,
  ).toBeUndefined();
  state.admin = true;
  expect((await change("unpublish")).status).toBe(200);
  expect((await get("key=" + key)).status).toBe(404);
  expect((await change("discard")).status).toBe(200);
  expect(state.db.size).toBe(0);
});
it.each([
  { lat: 0 },
  { lng: 4 },
  { date: "2024-02-30" },
  { date: "2999-01-01" },
  { photo: "/9j/AA==" },
  { consent: false },
  { trap: "bot" },
  { published: true },
  { source: "verified" },
])("rejects unsafe or invalid data %o", async (change) => {
  expect((await POST(req({ ...sample, ...change }))).status).toBe(422);
  expect(state.db.size).toBe(0);
});
it("refuses public storage", async () => {
  state.public = true;
  expect((await POST(req(sample))).status).toBe(503);
});
it("rejects cross-site requests", async () =>
  expect((await POST(req(sample, "POST", "https://example.org"))).status).toBe(
    403,
  ));
it("rejects invalid keys", async () =>
  expect((await get("key=../pending/report")).status).toBe(400));
it("limits repeated attempts", async () => {
  for (let i = 0; i < 12; i++) await POST(req({}, "POST", origin, "burst"));
  expect((await POST(req(sample, "POST", origin, "burst"))).status).toBe(429);
});
it("checks storage once without putting fixtures on the map", async () => {
  for (let i = 0; i < 2; i++)
    expect(await (await get("ready=1")).json()).toEqual({ ready: true });
  expect([...state.db.keys()]).toEqual(["system/photo-check-v1.json"]);
  expect((await (await get()).json()).items).toEqual([]);
});
