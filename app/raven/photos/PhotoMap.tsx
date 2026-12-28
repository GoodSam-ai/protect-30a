"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Camera,
  ArrowLeft,
  MapPin,
  LockKeyhole,
  Images,
  ArrowUpRight,
} from "lucide-react";
import { today, within, type Listing } from "@/lib/raven-photos";
import "leaflet/dist/leaflet.css";
import "./photos.css";

type Pin = { lat: number; lng: number; source: "manual" | "photo" };
type Queue = "" | "pending" | "published";
const api = "/api/raven-photos";
const view = (mode: Queue) => (mode ? "review=" + mode + "&" : "");
const image = (key: string, mode: Queue) =>
  api + "?" + view(mode) + "key=" + encodeURIComponent(key);
const nice = (date: string) =>
  new Date(date + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
async function request(url: string, method = "GET", body?: object) {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Error(
      data?.error || "Unable to confirm. Check your connection and try again.",
    );
  return data;
}
function MapView({
  items,
  pin,
  editing,
  pick,
  open,
}: {
  items: Listing[];
  pin: Pin | null;
  editing: boolean;
  pick: (p: Pin) => void;
  open: (items: Listing[]) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let gone = false,
      remove = () => {};
    import("leaflet")
      .then((L) => {
        if (gone || !el.current) return;
        const map = L.map(el.current, {
          scrollWheelZoom: false,
          zoomAnimation: false,
          fadeAnimation: false,
          minZoom: 10,
          maxZoom: 18,
          attributionControl: true,
        });
        remove = () => map.remove();
        map.attributionControl.setPrefix(false);
        map.setView(
          pin ? [pin.lat, pin.lng] : [30.387, -86.325],
          pin ? 16 : 13,
        );
        const tiles = L.tileLayer(
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19,
          },
        ).addTo(map);
        tiles.on("tileerror", () => {
          if (!gone) setProblem(true);
        });
        tiles.on("tileload", () => {
          if (!gone) setProblem(false);
        });
        const icon = (n: number) =>
          L.divIcon({
            className: "flood-pin",
            iconSize: [34, 34],
            html: n ? String(n) : "+",
          });
        if (editing) {
          if (pin)
            L.marker([pin.lat, pin.lng], {
              icon: icon(0),
              title: "Selected location",
            }).addTo(map);
          map.on("click", ({ latlng }) =>
            pick({
              lat: +latlng.lat.toFixed(6),
              lng: +latlng.lng.toFixed(6),
              source: "manual",
            }),
          );
        } else {
          const groups = new Map<string, Listing[]>();
          for (const item of items) {
            const key = item.lat + "," + item.lng;
            groups.set(key, [...(groups.get(key) || []), item]);
          }
          if (items.length)
            map.fitBounds(
              items.map((i) => [i.lat, i.lng] as [number, number]),
              { padding: [32, 32], maxZoom: 14, animate: false },
            );
          for (const group of groups.values()) {
            const { lat, lng } = group[0];
            L.marker([lat, lng], {
              icon: icon(group.length),
              title: "Open " + group.length + " photo(s)",
            })
              .addTo(map)
              .on("click", () => open(group));
          }
        }
      })
      .catch(() => {
        if (!gone) setProblem(true);
      });
    return () => {
      gone = true;
      remove();
    };
  }, [items, pin, editing, pick, open]);
  return (
    <>
      <div
        className="fmap"
        ref={el}
        aria-label={
          editing
            ? "Tap to place your photo"
            : "Map of approximate report locations"
        }
      />
      {problem && (
        <p role="status">
          Map tiles unavailable.{" "}
          {editing
            ? "Enter the coordinates below."
            : "Use the photo list below."}
        </p>
      )}
    </>
  );
}
async function prepare(file: File) {
  if (file.size > 25000000)
    throw Error("Please choose a file smaller than 25 MB.");
  if (
    !/^image\/(jpe?g|png|webp|heic|heif|avif)$/i.test(file.type) &&
    !(file.type === "" && /\.(heic|heif|jpg|jpeg)$/i.test(file.name))
  )
    throw Error("Use a JPEG, PNG or another supported photo.");
  const exif = await import("exifr");
  const gps = await exif.gps(file).catch(() => null);
  const tags = await exif
    .parse(file, { pick: ["DateTimeOriginal"], reviveValues: false })
    .catch(() => null);
  const date = String(tags?.DateTimeOriginal || "")
    .slice(0, 10)
    .replaceAll(":", "-");
  const url = URL.createObjectURL(file),
    img = new Image();
  try {
    img.src = url;
    await img.decode().catch(() => {
      throw Error(
        "This browser cannot read that photo. Try exporting it as JPEG.",
      );
    });
    const w = img.naturalWidth,
      h = img.naturalHeight;
    if (Math.min(w, h) < 64 || w * h > 60000000)
      throw Error(
        "Choose a photo between 64 pixels per side and 60 megapixels.",
      );
    const scale = Math.min(1, 1800 / Math.max(w, h)),
      canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Try a smaller photo.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let photo = canvas.toDataURL("image/jpeg", 0.87);
    if (photo.length > 3000000) photo = canvas.toDataURL("image/jpeg", 0.7);
    if (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 3000000)
      throw Error("Try a smaller photo.");
    return {
      photo,
      date: /^\d{4}-\d\d-\d\d$/.test(date) && date <= today() ? date : "",
      gps,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
export default function PhotoMap() {
  const [mode, setMode] = useState<Queue>(""),
    [items, setItems] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(""),
    [date, setDate] = useState(""),
    [pin, setPin] = useState<Pin | null>(null);
  const [lat, setLat] = useState(""),
    [lng, setLng] = useState(""),
    [info, setInfo] = useState(""),
    [receipt, setReceipt] = useState("");
  const [selected, setSelected] = useState<Listing[]>([]),
    [detail, setDetail] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    locationBox = useRef<HTMLDivElement>(null);
  const load = useCallback(async (queue: Queue) => {
    setMode(queue);
    setError("");
    setLoading(true);
    try {
      const rows: Listing[] = [];
      let offset: number | null = 0;
      while (offset !== null) {
        const batch = await request(
          api + "?" + view(queue) + "offset=" + offset,
        );
        rows.push(...batch.items);
        offset = batch.next;
      }
      setItems(rows);
    } catch (e) {
      setItems([]);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search).get("review");
    void load(q === "pending" || q === "published" ? q : "");
  }, [load]);
  const pick = useCallback((p: Pin) => {
    if (!within(p.lat, p.lng)) {
      setInfo(
        "That pin is outside the South Walton area. Choose another spot.",
      );
      setPin(null);
      setLat("");
      setLng("");
      return;
    }
    setPin(p);
    setLat(String(p.lat));
    setLng(String(p.lng));
    setInfo(
      p.source === "photo"
        ? "Location found in the photo. Check the pin before sending."
        : "You placed this pin. Check it before sending.",
    );
  }, []);
  const open = useCallback((list: Listing[]) => {
    setSelected(list);
    setDetail("");
    dialog.current?.showModal();
  }, []);
  function clear() {
    setPhoto("");
    setDate("");
    setPin(null);
    setLat("");
    setLng("");
    setInfo("");
  }
  async function choose(file: File) {
    clear();
    setBusy(true);
    setReceipt("");
    try {
      const data = await prepare(file);
      setPhoto(data.photo);
      setDate(data.date);
      if (data.gps && Number.isFinite(data.gps.latitude))
        pick({
          lat: +data.gps.latitude.toFixed(6),
          lng: +data.gps.longitude.toFixed(6),
          source: "photo",
        });
      else
        setInfo(
          "No GPS found. Tap the map where you took the photo, or enter coordinates.",
        );
      requestAnimationFrame(() =>
        locationBox.current?.scrollIntoView({ block: "start" }),
      );
    } catch (e) {
      setInfo((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !pin || !date || !photo) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setInfo("Sending your report…");
    try {
      const data = await request(api, "POST", {
        photo: photo.split(",")[1],
        ...pin,
        date,
        trap: form.get("website"),
        consent: form.get("permission") === "on",
      });
      clear();
      setReceipt(data.reference);
      window.scrollTo(0, 0);
    } catch (e) {
      setInfo((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function moderate(key: string, action: string) {
    if (
      action === "discard" &&
      !confirm("Permanently delete this pending report?")
    )
      return;
    if (
      action === "publish" &&
      !confirm(
        "Publish this photo, date and approximate pin? Check faces, license plates, addresses and relevance first.",
      )
    )
      return;
    setBusy(true);
    try {
      await request(api, "PATCH", { key, action });
      dialog.current?.close();
      await load(mode);
    } catch (e) {
      setDetail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="rphotos">
      <nav>
        <a href="/raven">
          <ArrowLeft size={18} /> Raven project
        </a>
        <strong>Protect30A</strong>
      </nav>
      <header>
        <div className="eyebrow">Sandestin &amp; South Walton</div>
        <h1>{mode ? "Review flood photos" : "Where did you see flooding?"}</h1>
        {mode ? (
          <>
            <p>
              Check each photo for privacy and relevance. Exact coordinates are
              for administrators only.
            </p>
            <a href="?review=pending">Pending</a> ·{" "}
            <a href="?review=published">Published</a> ·{" "}
            <a href="/raven/photos">Public map</a>
          </>
        ) : (
          <>
            <p>
              Share a photo you took. Check the date and pin, then send it to
              Protect30A for review.
            </p>
            {!loading && !error && (
              <label className="choose">
                <Camera size={22} />
                {busy
                  ? "Working…"
                  : photo
                    ? "Choose a different photo"
                    : "Submit your flooding photo"}
                <input
                  type="file"
                  aria-label="Choose a flooding photo"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void choose(f);
                  }}
                />
              </label>
            )}
            <small>
              Up to 25 MB · JPEG, PNG or phone photos your browser can open
            </small>
          </>
        )}
      </header>
      {receipt && (
        <section role="status">
          <h2>Received for review</h2>
          <p>
            Your photo is private until approved. Keep the original file and
            this reference.
          </p>
          <code>{receipt}</code>
        </section>
      )}
      {info && !photo && <p role="alert">{info}</p>}
      <section id="map" ref={locationBox}>
        {photo ? (
          <>
            <h2>
              <MapPin /> Confirm the photo location
            </h2>
            <p role="status">{info}</p>
            <img
              className="preview"
              src={photo}
              alt="Your selected flood photo"
            />
            <p>Tap the map to move the pin. Zoom in for accuracy.</p>
          </>
        ) : (
          <>
            <h2>
              <MapPin />
              {mode
                ? mode === "pending"
                  ? "Pending review"
                  : "Published reports"
                : "Community flood map"}
            </h2>
            <p>
              Tap a numbered pin to open photos. Public locations use a roughly
              500-meter grid. Reports show observations and do not establish
              what caused flooding.
            </p>
          </>
        )}
        <MapView
          items={items}
          pin={pin}
          editing={!!photo}
          pick={pick}
          open={open}
        />
        {photo ? (
          <form onSubmit={submit}>
            <fieldset disabled={busy}>
              <div className="coords">
                <label>
                  Latitude
                  <input
                    type="number"
                    step="any"
                    min="30.30"
                    max="30.48"
                    required
                    value={lat}
                    onChange={(e) => {
                      setLat(e.target.value);
                      setPin(null);
                    }}
                  />
                </label>
                <label>
                  Longitude
                  <input
                    type="number"
                    step="any"
                    min="-86.56"
                    max="-85.95"
                    required
                    value={lng}
                    onChange={(e) => {
                      setLng(e.target.value);
                      setPin(null);
                    }}
                  />
                </label>
              </div>
              {!pin && (
                <button
                  type="button"
                  disabled={!lat || !lng}
                  onClick={() =>
                    pick({
                      lat: Number(lat),
                      lng: Number(lng),
                      source: "manual",
                    })
                  }
                >
                  Set pin from coordinates
                </button>
              )}
              <label>
                Date photographed
                <input
                  type="date"
                  required
                  value={date}
                  max={today()}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <input hidden name="website" tabIndex={-1} autoComplete="off" />
              <p>
                <LockKeyhole size={16} /> Administrators can review the precise
                pin. We store a resized copy without embedded metadata. Keep
                your original. Avoid visible faces, addresses and license
                plates.
              </p>
              <label className="permission">
                <input type="checkbox" required name="permission" />I took this
                photo and authorize Protect30A to store its location and
                publicly show the photo, date and approximate location after
                review.
              </label>
              <button disabled={!pin || !date} type="submit">
                Send for review
              </button>{" "}
              <button className="cancel" type="button" onClick={clear}>
                Cancel
              </button>
              {!info.startsWith("Location found") &&
                !info.startsWith("You placed") && (
                  <p aria-live="polite">{info}</p>
                )}
            </fieldset>
          </form>
        ) : loading ? (
          <p role="status">Loading photos…</p>
        ) : error ? (
          <p role="alert">
            {error} <button onClick={() => load(mode)}>Retry</button>
          </p>
        ) : (
          <>
            <h3>
              <Images size={20} /> {items.length}{" "}
              {mode === "pending" ? "pending" : "published"}{" "}
              {items.length === 1 ? "photo" : "photos"}
            </h3>
            {!items.length && (
              <p>
                {mode
                  ? "No photos in this queue."
                  : "Approved photos will appear here and on the map."}
              </p>
            )}
            <div className="thumbs">
              {items.map((r) => (
                <button key={r.key} onClick={() => open([r])}>
                  <img
                    loading="lazy"
                    src={image(r.key, mode)}
                    alt={"Report from " + nice(r.date)}
                  />
                  {nice(r.date)}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
      <footer>
        Map tiles by OpenStreetMap. Viewing a map requests tiles for the area in
        view. <a href="/records-privacy">Privacy</a> ·{" "}
        <a href="/raven/photos?review=pending">Admin review</a>
      </footer>
      <dialog
        ref={dialog}
        onClose={() => setSelected([])}
        aria-label="Flooding reports"
      >
        <button className="close" onClick={() => dialog.current?.close()}>
          Close
        </button>
        {selected.map((r) => (
          <article key={r.key}>
            <h3>{nice(r.date)}</h3>
            <a href={image(r.key, mode)} target="_blank" rel="noopener">
              <img
                src={image(r.key, mode)}
                alt={"Flooding report on " + nice(r.date)}
              />
              Open photo <ArrowUpRight size={16} />
            </a>
            {mode && (
              <div>
                <small>Reference {r.key.split("_")[3].slice(0, -5)}</small>
                <button
                  onClick={async () => {
                    try {
                      const d = await request(
                        image(r.key, mode) + "&details=1",
                      );
                      setDetail(
                        r.key.split("_")[3].slice(0, 8) +
                          " · " +
                          d.lat +
                          ", " +
                          d.lng +
                          " · " +
                          (d.source === "photo"
                            ? "Photo GPS reported"
                            : "Manual pin") +
                          " · received " +
                          d.received,
                      );
                    } catch {
                      setDetail("Details unavailable");
                    }
                  }}
                >
                  Private details
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    moderate(
                      r.key,
                      mode === "pending" ? "publish" : "unpublish",
                    )
                  }
                >
                  {mode === "pending" ? "Publish" : "Unpublish"}
                </button>
                {mode === "pending" && (
                  <button
                    disabled={busy}
                    className="cancel"
                    onClick={() => moderate(r.key, "discard")}
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
        {mode && <p role="status">{detail}</p>}
      </dialog>
    </main>
  );
}
