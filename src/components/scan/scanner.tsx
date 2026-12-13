"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useStorefront } from "@/components/storefront-provider";
import { buildClientLiveConfig } from "@/engine/live/config";
import { useLiveSession } from "@/engine/live/use-live-session";
import { createToolDispatcher } from "@/engine/tools/dispatcher";
import { getPurpose, listPurposes, toAgentSpec } from "@/purposes";
import type { Item } from "@/server/items/types";

import styles from "./scanner.module.css";

type PublicItem = Omit<Item, "embedding">;

/** Must match STORE_CURRENCY in server/connectors/storefront.ts. */
const STORE_CURRENCY = "USD";

/**
 * Seller controls for one item: set an asking price and list it in the
 * voice storefront, see it there, or take it down.
 */
function StoreListing({ item, onChange }: { item: PublicItem; onChange: () => void }) {
  const suggested =
    item.listingPrice?.amount ??
    (item.price?.currency === STORE_CURRENCY ? item.price.median : undefined);
  const [price, setPrice] = useState(suggested ? String(suggested) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (item.status === "sold") {
    return <p className={styles.sold}>Sold in the store</p>;
  }

  if (item.status === "listed" && item.listings.storefront) {
    return (
      <div className={styles.listed}>
        <span>
          In store at {formatMoney(item.listingPrice?.amount ?? 0, STORE_CURRENCY)} ·{" "}
          <Link href={`/product/${item.listings.storefront}`}>View</Link>
        </span>
        <button
          type="button"
          className={styles.linkButton}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await fetch(`/api/items/${item.id}/publish?connector=storefront`, { method: "DELETE" });
            setBusy(false);
            onChange();
          }}
        >
          Unlist
        </button>
      </div>
    );
  }

  return (
    <form
      className={styles.listForm}
      onSubmit={async (event) => {
        event.preventDefault();
        const amount = Number(price);
        if (!price.trim() || !Number.isFinite(amount) || amount <= 0) {
          setError("Enter an asking price first.");
          return;
        }
        setBusy(true);
        setError(null);
        const response = await fetch(`/api/items/${item.id}/publish`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ connector: "storefront", price: amount }),
        });
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setBusy(false);
        if (!response.ok) {
          setError(payload.error ?? "Couldn't list it. Try again.");
          return;
        }
        onChange();
      }}
    >
      <label className={styles.priceField}>
        <span>$</span>
        <input
          inputMode="decimal"
          placeholder="Price"
          value={price}
          onChange={(event) => {
            setPrice(event.target.value);
            setError(null);
          }}
          aria-label={`Asking price for ${item.title} in US dollars`}
        />
      </label>
      <button type="submit" className={styles.listButton} disabled={busy}>
        {busy ? "Listing…" : "List in store"}
      </button>
      {error ? <p className={styles.listError}>{error}</p> : null}
    </form>
  );
}

const STATUS_LABEL: Record<string, string> = {
  idle: "Off",
  connecting: "Connecting…",
  listening: "Watching",
  thinking: "Thinking…",
  speaking: "Speaking",
  error: "Error",
};

function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat(currency === "USD" ? "en-US" : "de-DE", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Camera + voice scanner shared by every camera purpose (sell, inventory,
 * declutter). Live mode streams camera and mic into Gemini Live and lets the
 * agent record items through the tool gateway; Snap mode sends one frame to
 * /api/scan with no voice.
 */
export function Scanner({ purposeId }: { purposeId: string }) {
  const purpose = getPurpose(purposeId)!;
  const cameraPurposes = listPurposes().filter((entry) => entry.usesCamera);
  const storefront = useStorefront();

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const [sessionId] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState<PublicItem[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshItems = useCallback(async () => {
    try {
      const response = await fetch(`/api/items?purpose=${encodeURIComponent(purposeId)}`);
      const payload = (await response.json()) as { items?: PublicItem[] };
      setItems(payload.items ?? []);
    } catch {}
  }, [purposeId]);

  const live = useLiveSession({
    purposeId,
    buildConfig: (handle) => buildClientLiveConfig(toAgentSpec(purpose), handle),
    onToolCall: (call) => dispatchTool(call),
    videoFps: 1,
  });

  const dispatchTool = useMemo(
    () =>
      createToolDispatcher(
        purpose,
        {
          stopSession: () => {
            window.setTimeout(() => void stopLive(), 400);
            return { stopped: true };
          },
        },
        {
          sessionId,
          onServerResult: () => void refreshItems(),
          // Send a sharper frame with addItem so the server can crop a photo.
          attachFrame: (name) =>
            name === "addItem" && videoRef.current ? live.captureFrame(videoRef.current, 1280) : null,
        },
      ),
    // stopLive is stable enough for a dispatcher rebuilt per purpose/session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [purpose, sessionId, refreshItems],
  );

  const startCamera = async () => {
    if (cameraStreamRef.current) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraOn(true);
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Camera permission was denied.");
      return false;
    }
  };

  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  };

  const startLive = async () => {
    setNotice(null);
    if (storefront.status !== "idle" && storefront.status !== "error") {
      await storefront.stopSession("Switching to the scanner.");
    }
    if (!(await startCamera())) return;
    await live.start();
    if (videoRef.current) live.attachVideo(videoRef.current);
  };

  async function stopLive() {
    await live.stop();
    stopCamera();
  }

  const snap = async () => {
    setNotice(null);
    if (!(await startCamera()) || !videoRef.current) return;
    // Give a freshly started camera a moment to expose its first frame.
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    const frame = live.captureFrame(videoRef.current, 1280);
    if (!frame) {
      setNotice("The camera isn't ready yet. Try again in a second.");
      return;
    }
    setSnapping(true);
    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: purposeId, image: frame }),
      });
      const payload = (await response.json()) as { found?: number; error?: string };
      setNotice(
        payload.error ??
          (payload.found ? `Found ${payload.found} item${payload.found === 1 ? "" : "s"}.` : "Nothing found in that shot."),
      );
      await refreshItems();
    } finally {
      setSnapping(false);
    }
  };

  const removeListedItem = async (id: string) => {
    await fetch(`/api/items/${id}`, { method: "DELETE" });
    await refreshItems();
  };

  useEffect(() => {
    void refreshItems();
  }, [refreshItems]);

  // Pick up items and prices written by tools and background jobs.
  useEffect(() => {
    if (!live.isActive && !items.some((item) => item.enrichment?.pricing === "pending")) return;
    const timer = window.setInterval(() => void refreshItems(), 5000);
    return () => window.clearInterval(timer);
  }, [live.isActive, items, refreshItems]);

  useEffect(() => () => stopCamera(), []);

  const priced = items.filter((item) => item.price);
  const currency = priced[0]?.price?.currency;
  const singleCurrency = priced.every((item) => item.price?.currency === currency);
  const total =
    currency && singleCurrency
      ? priced.reduce(
          (sum, item) => ({ low: sum.low + item.price!.low, high: sum.high + item.price!.high }),
          { low: 0, high: 0 },
        )
      : null;

  return (
    <div className={styles.page}>
      <header className={styles.intro}>
        <nav className={styles.purposes} aria-label="Scan purpose">
          {cameraPurposes.map((entry) => (
            <Link
              key={entry.id}
              href={`/scan/${entry.id}`}
              className={entry.id === purpose.id ? styles.purposeActive : styles.purpose}
            >
              {entry.name}
            </Link>
          ))}
        </nav>
        <h1 className={styles.title}>{purpose.name}</h1>
        <p className={styles.tagline}>{purpose.tagline}</p>
        <p className={styles.privacy}>
          Camera frames and your voice are sent to Google Gemini to identify items. Items and
          photos are saved to a private workspace for this browser; photos become public only
          when you list an item for sale.
        </p>
      </header>

      <div className={styles.layout}>
        <section className={styles.stage}>
          <video ref={videoRef} className={styles.video} playsInline muted autoPlay />
          {!cameraOn ? <div className={styles.placeholder}>Camera is off</div> : null}
          <span className={styles.status} data-status={live.status}>
            {STATUS_LABEL[live.status]}
          </span>
          {live.userCaption || live.agentCaption ? (
            <div className={styles.captions}>
              {live.userCaption ? <p className={styles.userCaption}>{live.userCaption}</p> : null}
              {live.agentCaption ? <p className={styles.agentCaption}>{live.agentCaption}</p> : null}
            </div>
          ) : null}
          <div className={styles.controls}>
            {live.isActive ? (
              <button type="button" className={styles.stop} onClick={() => void stopLive()}>
                Stop
              </button>
            ) : (
              <button type="button" className={styles.primary} onClick={() => void startLive()}>
                Start live scan
              </button>
            )}
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void snap()}
              disabled={snapping}
            >
              {snapping ? "Scanning…" : "Snap a photo"}
            </button>
          </div>
          {notice || live.error ? (
            <p className={styles.notice} role="status">
              {live.error ?? notice}
            </p>
          ) : null}
        </section>

        <section className={styles.items} aria-label="Items found">
          <div className={styles.itemsHeader}>
            <h2>{items.length} item{items.length === 1 ? "" : "s"}</h2>
            {total && currency ? (
              <span className={styles.total}>
                {formatMoney(total.low, currency)}–{formatMoney(total.high, currency)}
                <small> across {priced.length} priced</small>
              </span>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className={styles.empty}>
              Start a live scan and talk while you point the camera, or snap a photo.
            </p>
          ) : (
            <ul className={styles.list}>
              {items.map((item) => (
                <li key={item.id} className={styles.card}>
                  {item.photos[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.photos[0]} alt="" className={styles.thumb} />
                  ) : (
                    <div className={styles.thumbEmpty} aria-hidden="true" />
                  )}
                  <div className={styles.cardMain}>
                    <p className={styles.itemTitle}>{item.title}</p>
                    <p className={styles.itemMeta}>
                      {[
                        item.category,
                        ...Object.entries(item.attributes)
                          .filter(
                            ([key, value]) =>
                              key !== "reason" && typeof value === "string" && value !== "unknown",
                          )
                          .slice(0, 3)
                          .map(([, value]) => value as string),
                      ].join(" · ")}
                    </p>
                    {typeof item.attributes.reason === "string" ? (
                      <p className={styles.itemReason}>{item.attributes.reason}</p>
                    ) : null}
                    {purpose.publishTargets.includes("storefront") ? (
                      <StoreListing item={item} onChange={() => void refreshItems()} />
                    ) : null}
                  </div>
                  <div className={styles.cardSide}>
                    <p className={styles.price}>
                      {item.price
                        ? `${formatMoney(item.price.low, item.price.currency)}–${formatMoney(item.price.high, item.price.currency)}`
                        : item.enrichment?.pricing === "pending"
                          ? "Pricing…"
                          : "No price yet"}
                    </p>
                    {item.price ? (
                      <p className={styles.priceSource}>
                        {item.price.sampleSize} {item.price.source.replace(/-/g, " ")}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className={styles.remove}
                      onClick={() => void removeListedItem(item.id)}
                      aria-label={`Remove ${item.title}`}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
