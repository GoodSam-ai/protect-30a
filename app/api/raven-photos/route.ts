import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canAdmin, getCurrentUserAndProfile } from "@/lib/auth/session";
import { grid, listing, today, within } from "@/lib/raven-photos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const bucket = "p30-raven-reports-v1";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const fail = (error: string, status = 400) => json({ error }, status);
const unavailable = () =>
  fail("Photo storage is unavailable. Please try again later.", 503);
const allowed = async () => {
  const { user, profile } = await getCurrentUserAndProfile();
  return Boolean(user && canAdmin(profile));
};
async function files() {
  const storage = createSupabaseAdminClient().storage;
  let result = await storage.getBucket(bucket);
  if (result.error && /not found|does not exist/i.test(result.error.message)) {
    const setup = await storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 3500000,
      allowedMimeTypes: ["application/json"],
    });
    if (setup.error) console.warn("Raven private bucket setup failed");
    result = await storage.getBucket(bucket);
  }
  if (result.error || result.data?.public !== false)
    throw Error("Private storage required");
  return storage.from(bucket);
}
const attempts = new Map<string, { until: number; n: number }>();
function limited(req: Request) {
  const ip =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0] ||
    req.headers.get("x-forwarded-for")?.split(",")[0] ||
    "local";
  const now = Date.now();
  for (const [id, r] of attempts) if (r.until <= now) attempts.delete(id);
  if (attempts.size >= 5000) return true;
  const r = attempts.get(ip) ?? { until: now + 600000, n: 0 };
  attempts.set(ip, r);
  return ++r.n > 12;
}
const input = z
  .object({
    photo: z
      .string()
      .max(3000000)
      .regex(/^\/9j\/[a-zA-Z0-9+/]+=*$/),
    lat: z.number(),
    lng: z.number(),
    source: z.enum(["photo", "manual"]),
    date: z.iso.date(),
    consent: z.literal(true),
    trap: z.literal(""),
  })
  .strict();
function sameSite(req: Request) {
  return (
    req.headers.get("origin") === new URL(req.url).origin &&
    req.headers.get("content-type")?.split(";")[0] === "application/json"
  );
}
async function body(req: Request, limit: number) {
  if (!req.body || Number(req.headers.get("content-length")) > limit)
    return null;
  const reader = req.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
export async function POST(req: Request) {
  if (!sameSite(req))
    return fail("Submit from the Protect30A photo form.", 403);
  if (limited(req))
    return fail("Please wait ten minutes before submitting again.", 429);
  const result = input.safeParse(await body(req, 3100000));
  if (!result.success)
    return fail("Check the photo, date, pin and consent.", 422);
  const { lat, lng, date, source, photo } = result.data;
  if (!within(lat, lng) || date > today())
    return fail(
      "Use a South Walton location and a date no later than today.",
      422,
    );
  let jpeg: Buffer;
  try {
    const image = sharp(Buffer.from(photo, "base64"), {
      limitInputPixels: 6000000,
      failOn: "error",
    });
    const meta = await image.metadata();
    if (meta.format !== "jpeg" || Math.min(meta.width, meta.height) < 64)
      throw Error();
    jpeg = await image
      .rotate()
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 84 })
      .toBuffer();
    if (jpeg.length > 2400000) throw Error();
  } catch {
    return fail("Choose a readable photo and try again.", 422);
  }
  try {
    const store = await files();
    const id = randomUUID();
    const key =
      [date, grid(lat).toFixed(3), grid(lng).toFixed(3), id].join("_") +
      ".json";
    // Only a coarse grid cell and date are in the publicly listable name.
    const data = JSON.stringify({
      lat,
      lng,
      source,
      date,
      consent: "public-photo-coarse-pin-v1",
      received: new Date().toISOString(),
      jpeg: jpeg.toString("base64"),
    });
    const { error } = await store.upload("pending/" + key, Buffer.from(data), {
      contentType: "application/json",
      upsert: false,
    });
    if (error) throw error;
    return json({ reference: id }, 201);
  } catch {
    return unavailable();
  }
}
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const review = q.has("review");
  const folder =
    review && q.get("review") === "pending" ? "pending" : "published";
  try {
    if (review && !(await allowed()))
      return fail("Sign in with a Protect30A administrator account.", 403);
    const key = q.get("key");
    if (key !== null && !listing(key)) return fail("Invalid photo reference.");
    const store = await files();
    if (q.has("ready")) {
      // One small, nonresident storage fixture outside both report folders.
      const path = "system/photo-check-v1.json";
      const marker = '{"version":1}';
      let check = await store.download(path);
      if (!check.data) {
        const write = await store.upload(path, Buffer.from(marker), {
          contentType: "application/json",
          upsert: false,
        });
        if (write.error)
          console.warn(
            "Raven storage readiness check: marker write unavailable",
          );
        check = await store.download(path);
      }
      if (!check.data || (await check.data.text()) !== marker)
        return unavailable();
      const list = await store.list("published", { limit: 1 });
      if (list.error) return unavailable();
      return Response.json(
        { ready: true },
        { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
      );
    }
    if (key) {
      const { data, error } = await store.download(folder + "/" + key);
      if (error || !data) return fail("Photo unavailable.", 404);
      const record = JSON.parse(await data.text());
      if (review && q.has("details"))
        return json({
          lat: record.lat,
          lng: record.lng,
          source: record.source,
          received: record.received,
        });
      return new Response(new Uint8Array(Buffer.from(record.jpeg, "base64")), {
        headers: {
          ...headers,
          "Content-Type": "image/jpeg",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    }
    const offset = Number(q.get("offset") || 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000)
      return fail("Invalid page.");
    const { data, error } = await store.list(folder, {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "desc" },
    });
    if (error || !data) throw Error();
    return json({
      items: data.map((o) => listing(o.name)).filter(Boolean),
      next: data.length === 100 ? offset + 100 : null,
    });
  } catch {
    console.error(
      "Raven listing unavailable",
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
        process.env.NEXT_PUBLIC_SUPABASE_URL
        ? "storage or authorization"
        : "configuration",
    );
    return unavailable();
  }
}
export async function PATCH(req: Request) {
  if (!sameSite(req)) return fail("Invalid request.", 403);
  try {
    if (!(await allowed())) return fail("Administrator access required.", 403);
    const parsed = z
      .object({
        key: z.string(),
        action: z.enum(["publish", "unpublish", "discard"]),
      })
      .strict()
      .safeParse(await body(req, 500));
    if (!parsed.success || !listing(parsed.data.key))
      return fail("Invalid photo reference.");
    const { key, action } = parsed.data;
    const store = await files();
    const pending = "pending/" + key,
      published = "published/" + key;
    const { error } =
      action === "discard"
        ? await store.remove([pending])
        : action === "publish"
          ? await store.move(pending, published)
          : await store.move(published, pending);
    if (error) return fail("Refresh the queue and try again.", 409);
    return json({ ok: true });
  } catch {
    return unavailable();
  }
}
